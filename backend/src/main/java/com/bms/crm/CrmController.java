package com.bms.crm;

import com.bms.audit.AuditService;
import com.bms.business.BusinessService;
import com.bms.common.ApiException;
import com.bms.common.Db;
import com.bms.common.PageResponse;
import com.bms.security.CurrentUser;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

/** Customer relations: contacts, what was said, and what still has to be done for whom. */
@RestController
@PreAuthorize("hasAuthority('CUSTOMERS_MANAGE')")
public class CrmController {
    private final Db db;
    private final BusinessService businesses;
    private final AuditService audit;

    public CrmController(Db db, BusinessService businesses, AuditService audit) {
        this.db = db;
        this.businesses = businesses;
        this.audit = audit;
    }

    public record ContactRequest(@NotBlank @Size(max = 150) String name, @Size(max = 100) String jobTitle,
                                 @Size(max = 50) String phone, @Email @Size(max = 254) String email) {}
    /** dueDate makes it a follow-up that stays open until it is marked done. */
    public record ActivityRequest(@NotNull @Pattern(regexp = "CALL|MESSAGE|EMAIL|MEETING|NOTE|TASK") String type,
                                  @NotBlank @Size(max = 1000) String body, LocalDate dueDate) {}

    /** Everything about one customer on a page: figures, contacts, history. */
    @GetMapping("/api/customers/{id}/profile")
    @Transactional(readOnly = true)
    public Map<String, Object> profile(@PathVariable Long id) {
        var p = customer(id);
        Map<String, Object> c = db.one("""
                select count(*) as sale_count, coalesce(sum(total - refunded_total), 0) as spent, max(created_at) as last_sale_at,
                       min(created_at) as first_sale_at
                from sales where customer_id = :id and business_id = :bid
                """, p, IllegalStateException::new);
        c.put("contacts", db.rows("select id, name, job_title, phone, email from customer_contacts where customer_id = :id order by name", p));
        c.put("activities", db.rows("""
                select a.id, a.type, a.body, a.due_date, a.done_at, a.created_at, u.full_name as user_name
                from customer_activities a join users u on u.id = a.user_id
                where a.customer_id = :id order by a.created_at desc, a.id desc limit 200
                """, p));
        c.put("topProducts", db.rows("""
                select i.product_name as name, sum(i.quantity - i.refunded_quantity) as quantity
                from sale_items i join sales s on s.id = i.sale_id where s.customer_id = :id and s.business_id = :bid
                group by i.product_id, i.product_name order by 2 desc limit 5
                """, p));
        c.put("openInvoices", db.rows("""
                select s.id, s.receipt_number as number, s.created_at, s.due_date, r.open_amount
                from open_receivables r join sales s on s.id = r.sale_id
                where r.customer_id = :id and r.open_amount > 0 order by s.created_at
                """, p));
        return c;
    }

    @GetMapping("/api/customers/segments")
    @Transactional(readOnly = true)
    public List<Map<String, Object>> segments() {
        return db.rows("""
                select segment as name, count(*) as customers, coalesce(sum(balance) filter (where balance > 0), 0) as owed
                from customers where business_id = :bid and segment is not null group by segment order by segment
                """, Db.p("bid", CurrentUser.businessId()));
    }

    @PostMapping("/api/customers/{id}/contacts")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public Map<String, Object> addContact(@PathVariable Long id, @Valid @RequestBody ContactRequest req) {
        long contact = db.insert("""
                insert into customer_contacts (business_id, customer_id, name, job_title, phone, email)
                values (:bid, :id, :name, :title, :phone, :email)
                """, customer(id).addValue("name", req.name().trim()).addValue("title", Db.blank(req.jobTitle()))
                .addValue("phone", Db.blank(req.phone())).addValue("email", Db.blank(req.email())));
        return Map.of("id", contact);
    }

    @DeleteMapping("/api/customers/{id}/contacts/{contactId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    public void removeContact(@PathVariable Long id, @PathVariable Long contactId) {
        if (db.update("delete from customer_contacts where id = :contact and customer_id = :id", customer(id).addValue("contact", contactId)) == 0) {
            throw ApiException.notFound("Contact");
        }
    }

    @PostMapping("/api/activities/{customerId}")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public Map<String, Object> addActivity(@PathVariable Long customerId, @Valid @RequestBody ActivityRequest req) {
        long id = db.insert("""
                insert into customer_activities (business_id, customer_id, type, body, due_date, user_id)
                values (:bid, :id, :type, :body, :due, :uid)
                """, customer(customerId).addValue("type", req.type()).addValue("body", req.body().trim())
                .addValue("due", req.dueDate()).addValue("uid", CurrentUser.get().userId()));
        return Map.of("id", id);
    }

    @PostMapping("/api/activities/{id}/done")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    public void done(@PathVariable Long id) {
        if (db.update("update customer_activities set done_at = now() where id = :id and business_id = :bid and done_at is null and due_date is not null",
                Db.p("id", id, "bid", CurrentUser.businessId())) == 0) {
            throw ApiException.notFound("Follow-up");
        }
        audit.record("FOLLOW_UP_DONE", "ACTIVITY", id, null);
    }

    /** Follow-ups that are still open, the most urgent first. */
    @GetMapping("/api/activities/follow-ups")
    @Transactional(readOnly = true)
    public PageResponse<Map<String, Object>> followUps(@RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "50") int size) {
        return db.page("""
                select a.id, a.type, a.body, a.due_date, a.customer_id, c.name as customer_name, c.phone as customer_phone,
                       u.full_name as user_name, a.due_date < :today as overdue
                """, """
                from customer_activities a join customers c on c.id = a.customer_id join users u on u.id = a.user_id
                where a.business_id = :bid and a.due_date is not null and a.done_at is null
                """, "a.due_date, a.id", Db.p("bid", CurrentUser.businessId(), "today", LocalDate.now(businesses.zone(CurrentUser.businessId()))), page, size);
    }

    private org.springframework.jdbc.core.namedparam.MapSqlParameterSource customer(Long id) {
        var p = Db.p("id", id, "bid", CurrentUser.businessId());
        db.one("select id from customers where id = :id and business_id = :bid", p, () -> ApiException.notFound("Customer"));
        return p;
    }
}
