package com.bms.notification;

import com.bms.branch.BranchContext;
import com.bms.business.Business;
import com.bms.business.BusinessService;
import com.bms.common.ApiException;
import com.bms.common.Db;
import com.bms.module.Module;
import com.bms.security.AuthUser;
import com.bms.security.CurrentUser;
import com.bms.security.Permission;
import com.bms.user.AppUser;
import com.bms.user.UserRepository;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.util.*;
import java.util.stream.Collectors;

/**
 * Things that need someone's attention, worked out from the live records each time, so a notice disappears by itself
 * once it is dealt with. Only which notices were read is stored.
 */
@RestController
@RequestMapping("/api/notifications")
public class NotificationController {
    public enum Kind {
        OUT_OF_STOCK(Permission.INVENTORY_MANAGE, Module.INVENTORY), LOW_STOCK(Permission.INVENTORY_MANAGE, Module.INVENTORY),
        EXPIRING(Permission.INVENTORY_MANAGE, Module.INVENTORY), TRANSFER_IN(Permission.INVENTORY_MANAGE, Module.INVENTORY),
        INVOICE_OVERDUE(Permission.CUSTOMERS_MANAGE, Module.INVOICING), BILL_DUE(Permission.SUPPLIER_PAYMENTS, Module.PURCHASING),
        FOLLOW_UP(Permission.CUSTOMERS_MANAGE, Module.CRM), LEAVE_REQUEST(Permission.HR, Module.HR);

        final Permission needs;
        final Module module;

        Kind(Permission needs, Module module) {
            this.needs = needs;
            this.module = module;
        }
    }

    /** key changes when the situation does, so a notice that was read comes back when something new happens. */
    public record Notice(String key, Kind kind, Long id, String title, String detail, Object value, LocalDate date, boolean read) {}
    public record Notices(List<Notice> items, long unread) {}
    public record ReadRequest(@NotEmpty @Size(max = 500) List<@NotBlank @Size(max = 120) String> keys) {}
    public record PreferencesRequest(@NotNull Set<@NotNull Kind> muted) {}

    private final Db db;
    private final BranchContext branches;
    private final BusinessService businesses;
    private final UserRepository users;

    public NotificationController(Db db, BranchContext branches, BusinessService businesses, UserRepository users) {
        this.db = db;
        this.branches = branches;
        this.businesses = businesses;
        this.users = users;
    }

    @GetMapping
    @Transactional(readOnly = true)
    public Notices list() {
        AuthUser me = CurrentUser.get();
        Business b = businesses.current();
        Set<Module> modules = Module.parse(b.getModules());
        Set<String> muted = Set.of(me().getMutedNotifications().split(","));
        Set<String> read = db.rows("select key from notification_reads where user_id = :uid", Db.p("uid", me.userId())).stream()
                .map(r -> (String) r.get("key")).collect(Collectors.toSet());
        LocalDate today = LocalDate.now(businesses.zone(b.getId()));
        List<Notice> all = new ArrayList<>();
        for (Kind k : Kind.values()) {
            if (!me.can(k.needs) || !modules.contains(k.module) || muted.contains(k.name())) continue;
            for (Map<String, Object> r : db.rows(sql(k), Db.p("bid", b.getId(), "branch", branches.filter(), "today", today))) {
                String key = k.name() + ":" + r.get("id") + ":" + r.get("state");
                all.add(new Notice(key, k, Db.id(r, "id"), (String) r.get("title"), (String) r.get("detail"), r.get("value"),
                        (LocalDate) r.get("date"), read.contains(key)));
            }
        }
        return new Notices(all, all.stream().filter(n -> !n.read()).count());
    }

    private static String sql(Kind k) {
        return switch (k) {
            case OUT_OF_STOCK, LOW_STOCK -> """
                    select id, name as title, q as value, case when q <= 0 then 'out' else 'low' end as state from (
                        select p.id, p.name, p.low_stock_threshold, case when cast(:branch as bigint) is null then p.stock_quantity
                               else coalesce((select quantity from branch_stock where branch_id = :branch and product_id = p.id), 0) end as q
                        from products p where p.business_id = :bid and p.active and p.track_stock) x
                    where q <= low_stock_threshold and\s""" + (k == Kind.OUT_OF_STOCK ? "q <= 0" : "q > 0") + " order by q, name limit 50";
            case EXPIRING -> """
                    select b.id, p.name as title, b.batch_number as detail, b.quantity_remaining as value, b.expiry_date as date,
                           case when b.expiry_date < :today then 'expired' else 'soon' end as state
                    from stock_batches b join products p on p.id = b.product_id
                    where b.business_id = :bid and b.quantity_remaining > 0 and b.expiry_date <= cast(:today as date) + 30
                      and (cast(:branch as bigint) is null or b.branch_id = :branch) order by b.expiry_date limit 50""";
            case TRANSFER_IN -> """
                    select t.id, t.transfer_number as title, f.name || ' → ' || d.name as detail, t.status as state
                    from stock_transfers t join branches f on f.id = t.from_branch_id join branches d on d.id = t.to_branch_id
                    where t.business_id = :bid and t.status = 'IN_TRANSIT' and (cast(:branch as bigint) is null or t.to_branch_id = :branch)
                    order by t.created_at limit 50""";
            case INVOICE_OVERDUE -> """
                    select s.id, s.receipt_number as title, c.name as detail, r.open_amount as value, s.due_date as date, 'overdue' as state
                    from open_receivables r join sales s on s.id = r.sale_id join customers c on c.id = s.customer_id
                    where r.business_id = :bid and r.open_amount > 0 and s.due_date < :today and (cast(:branch as bigint) is null or s.branch_id = :branch)
                    order by s.due_date limit 50""";
            case BILL_DUE -> """
                    select b.id, b.bill_number as title, s.name as detail, r.open_amount as value, b.due_date as date,
                           case when b.due_date < :today then 'overdue' else 'soon' end as state
                    from open_bills r join supplier_bills b on b.id = r.bill_id join suppliers s on s.id = b.supplier_id
                    where r.business_id = :bid and r.open_amount > 0 and b.due_date <= cast(:today as date) + 3 and (cast(:branch as bigint) is null or b.branch_id = :branch)
                    order by b.due_date limit 50""";
            case FOLLOW_UP -> """
                    select a.id, c.name as title, a.body as detail, a.due_date as date, a.customer_id as value, 'due' as state
                    from customer_activities a join customers c on c.id = a.customer_id
                    where a.business_id = :bid and a.done_at is null and a.due_date <= :today order by a.due_date limit 50""";
            case LEAVE_REQUEST -> """
                    select l.id, e.full_name as title, l.type as detail, l.days as value, l.from_date as date, l.status as state
                    from leave_requests l join employees e on e.id = l.employee_id
                    where l.business_id = :bid and l.status = 'PENDING' and (cast(:branch as bigint) is null or e.branch_id = :branch) order by l.from_date limit 50""";
        };
    }

    @PostMapping("/read")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    public void read(@Valid @RequestBody ReadRequest req) {
        for (String key : new HashSet<>(req.keys())) {
            db.update("insert into notification_reads (user_id, key) values (:uid, :key) on conflict do nothing",
                    Db.p("uid", CurrentUser.get().userId(), "key", key));
        }
    }

    @PutMapping("/preferences")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    public void preferences(@Valid @RequestBody PreferencesRequest req) {
        me().setMutedNotifications(req.muted().stream().sorted().map(Enum::name).collect(Collectors.joining(",")));
    }

    private AppUser me() {
        return users.findById(CurrentUser.get().userId()).orElseThrow(() -> ApiException.notFound("User"));
    }
}
