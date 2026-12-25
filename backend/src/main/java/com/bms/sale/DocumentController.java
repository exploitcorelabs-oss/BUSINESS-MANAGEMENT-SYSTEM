package com.bms.sale;

import com.bms.branch.BranchContext;
import com.bms.business.BusinessService;
import com.bms.common.Db;
import com.bms.common.PageResponse;
import com.bms.security.CurrentUser;
import com.bms.security.Permission;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.util.Map;

/** Quotations, customer orders and invoices. */
@RestController
@PreAuthorize("hasAnyAuthority('SALES_DOCUMENTS', 'SALES_VIEW_ALL')")
public class DocumentController {
    private final DocumentService documents;
    private final SaleViews views;
    private final Db db;
    private final BranchContext branches;
    private final BusinessService businesses;

    public DocumentController(DocumentService documents, SaleViews views, Db db, BranchContext branches, BusinessService businesses) {
        this.documents = documents;
        this.views = views;
        this.db = db;
        this.branches = branches;
        this.businesses = businesses;
    }

    public record StatusRequest(@NotNull @Pattern(regexp = "SENT|ACCEPTED|DECLINED|CANCELLED") String status) {}

    @GetMapping("/api/sales-documents")
    public PageResponse<Map<String, Object>> search(@RequestParam String type, @RequestParam(required = false) String status,
                                                    @RequestParam(required = false) Long customerId, @RequestParam(required = false) String q,
                                                    @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "25") int size) {
        return documents.search(type, status, customerId, q, page, size);
    }

    @GetMapping("/api/sales-documents/{id}")
    public Map<String, Object> get(@PathVariable Long id) {
        return documents.get(id);
    }

    @PostMapping("/api/sales-documents")
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasAuthority('SALES_DOCUMENTS')")
    public Map<String, Object> create(@Valid @RequestBody DocumentService.DocumentRequest req) {
        return documents.create(req);
    }

    @PutMapping("/api/sales-documents/{id}")
    @PreAuthorize("hasAuthority('SALES_DOCUMENTS')")
    public Map<String, Object> update(@PathVariable Long id, @Valid @RequestBody DocumentService.DocumentRequest req) {
        return documents.update(id, req);
    }

    @PostMapping("/api/sales-documents/{id}/status")
    @PreAuthorize("hasAuthority('SALES_DOCUMENTS')")
    public Map<String, Object> status(@PathVariable Long id, @Valid @RequestBody StatusRequest req) {
        return documents.setStatus(id, req.status());
    }

    @PostMapping("/api/sales-documents/{id}/order")
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasAuthority('SALES_DOCUMENTS')")
    public Map<String, Object> toOrder(@PathVariable Long id) {
        return documents.toOrder(id);
    }

    @PostMapping("/api/sales-documents/{id}/invoice")
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasAuthority('SALES_DOCUMENTS')")
    public SaleDtos.SaleDetail invoice(@PathVariable Long id, @Valid @RequestBody DocumentService.ConvertRequest req) {
        return views.detail(documents.invoice(id, req).getId());
    }

    @PostMapping("/api/invoices")
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasAuthority('SALES_DOCUMENTS')")
    public SaleDtos.SaleDetail createInvoice(@Valid @RequestBody DocumentService.InvoiceRequest req) {
        return views.detail(documents.invoice(req).getId());
    }

    private static final String INVOICES = """
            from sales s join customers c on c.id = s.customer_id join users u on u.id = s.cashier_id
            left join open_receivables r on r.sale_id = s.id
            where s.business_id = :bid and s.kind = 'INVOICE'
              and (cast(:branch as bigint) is null or s.branch_id = :branch)
              and (cast(:only as bigint) is null or s.cashier_id = :only)
            """;

    /** state: OPEN, OVERDUE or PAID. */
    @GetMapping("/api/invoices")
    @Transactional(readOnly = true)
    public PageResponse<Map<String, Object>> invoices(@RequestParam(required = false) String state,
                                                      @RequestParam(required = false) Long customerId, @RequestParam(required = false) String q,
                                                      @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "25") int size) {
        return db.page("""
                select s.id, s.receipt_number as number, s.created_at, s.due_date, s.total, s.refunded_total, s.status, s.customer_id,
                       c.name as customer_name, u.full_name as user_name, coalesce(r.open_amount, 0) as open_amount,
                       case when coalesce(r.open_amount, 0) = 0 then 'PAID' when s.due_date < :today then 'OVERDUE' else 'OPEN' end as state
                """, INVOICES + """
                  and (cast(:state as varchar) is null
                       or (:state = 'PAID' and coalesce(r.open_amount, 0) = 0)
                       or (:state = 'OPEN' and r.open_amount > 0)
                       or (:state = 'OVERDUE' and r.open_amount > 0 and s.due_date < :today))
                  and (cast(:customer as bigint) is null or s.customer_id = :customer)
                  and (cast(:q as varchar) is null or lower(s.receipt_number) like :q or lower(c.name) like :q)
                """, "s.created_at desc, s.id desc", scope().addValue("state", Db.blank(state)).addValue("customer", customerId)
                .addValue("q", Db.like(q)), page, size);
    }

    @GetMapping("/api/invoices/summary")
    @Transactional(readOnly = true)
    public Map<String, Object> summary() {
        return db.one("""
                select coalesce(sum(r.open_amount), 0) as open_amount, count(*) filter (where r.open_amount > 0) as open_count,
                       coalesce(sum(r.open_amount) filter (where s.due_date < :today), 0) as overdue_amount,
                       count(*) filter (where r.open_amount > 0 and s.due_date < :today) as overdue_count,
                       coalesce(sum(r.open_amount) filter (where s.due_date between :today and cast(:today as date) + 7), 0) as due_soon_amount
                """ + INVOICES, scope(), IllegalStateException::new);
    }

    private org.springframework.jdbc.core.namedparam.MapSqlParameterSource scope() {
        var me = CurrentUser.get();
        return Db.p("bid", me.businessId(), "branch", branches.filter(), "only", me.can(Permission.SALES_VIEW_ALL) ? null : me.userId(),
                "today", LocalDate.now(businesses.zone(me.businessId())));
    }
}
