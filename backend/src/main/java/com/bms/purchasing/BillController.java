package com.bms.purchasing;

import com.bms.accounting.LedgerService;
import com.bms.accounting.PostingService;
import com.bms.accounting.SystemAccount;
import com.bms.audit.AuditService;
import com.bms.branch.BranchContext;
import com.bms.business.BusinessService;
import com.bms.common.ApiException;
import com.bms.common.Db;
import com.bms.common.Money;
import com.bms.common.PageResponse;
import com.bms.inventory.InventoryService;
import com.bms.inventory.MovementType;
import com.bms.inventory.StockMovement;
import com.bms.product.Product;
import com.bms.product.ProductRepository;
import com.bms.security.AuthUser;
import com.bms.security.CurrentUser;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * What the business owes its suppliers: their invoices, payments to them and goods sent back. A supplier's balance
 * only changes together with a supplier_ledger row, under a lock on the supplier.
 */
@RestController
@PreAuthorize("hasAnyAuthority('PURCHASING', 'SUPPLIER_PAYMENTS')")
public class BillController {
    private final Db db;
    private final LedgerService ledger;
    private final PostingService postings;
    private final InventoryService inventory;
    private final ProductRepository products;
    private final BranchContext branches;
    private final BusinessService businesses;
    private final AuditService audit;
    private final ObjectMapper mapper;

    public BillController(Db db, LedgerService ledger, PostingService postings, InventoryService inventory, ProductRepository products,
                          BranchContext branches, BusinessService businesses, AuditService audit, ObjectMapper mapper) {
        this.db = db;
        this.ledger = ledger;
        this.postings = postings;
        this.inventory = inventory;
        this.products = products;
        this.branches = branches;
        this.businesses = businesses;
        this.audit = audit;
        this.mapper = mapper;
    }

    /** expenseCategory: leave out when the invoice is for goods taken into stock. */
    public record BillRequest(@NotNull Long supplierId, @Size(max = 100) String supplierRef, Long purchaseOrderId,
                              @Size(max = 60) String expenseCategory, boolean openingBalance,
                              @NotNull LocalDate billDate, LocalDate dueDate,
                              @NotNull @DecimalMin("0.00") @Digits(integer = 12, fraction = 2) BigDecimal netAmount,
                              @DecimalMin("0.00") @Digits(integer = 12, fraction = 2) BigDecimal taxAmount,
                              @Size(max = 500) String note) {}
    public record VoidRequest(@NotBlank @Size(max = 500) String reason) {}
    public record PaymentRequest(@NotNull @DecimalMin("0.01") @Digits(integer = 12, fraction = 2) BigDecimal amount,
                                 @NotNull Long accountId, @Size(max = 100) String reference, @Size(max = 500) String note) {}
    public record ReturnLine(@NotNull Long productId, @NotNull @Min(1) @Max(1_000_000) Integer quantity,
                             @NotNull @DecimalMin("0.00") @Digits(integer = 12, fraction = 2) BigDecimal unitCost) {}
    public record ReturnRequest(@NotNull Long supplierId, @NotBlank @Size(max = 500) String reason,
                                @NotEmpty @Size(max = 300) List<@Valid @NotNull ReturnLine> items) {}

    // ---------------------------------------------------------------- Supplier invoices

    @GetMapping("/api/bills")
    @Transactional(readOnly = true)
    public PageResponse<Map<String, Object>> bills(@RequestParam(required = false) String state, @RequestParam(required = false) Long supplierId,
                                                   @RequestParam(required = false) String q,
                                                   @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "25") int size) {
        return db.page("""
                select b.id, b.bill_number, b.supplier_ref, b.supplier_id, s.name as supplier_name, b.bill_date, b.due_date, b.net_amount,
                       b.tax_amount, b.total, b.note, b.void_reason, a.name as account_name, b.purchase_order_id, o.po_number,
                       coalesce(r.open_amount, 0) as open_amount,
                       case when b.voided then 'VOID' when coalesce(r.open_amount, 0) = 0 then 'PAID' when b.due_date < :today then 'OVERDUE' else 'OPEN' end as state
                """, """
                from supplier_bills b join suppliers s on s.id = b.supplier_id left join accounts a on a.id = b.account_id
                left join purchase_orders o on o.id = b.purchase_order_id left join open_bills r on r.bill_id = b.id
                where b.business_id = :bid and (cast(:branch as bigint) is null or b.branch_id = :branch)
                  and (cast(:supplier as bigint) is null or b.supplier_id = :supplier)
                  and (cast(:state as varchar) is null
                       or (:state = 'PAID' and not b.voided and coalesce(r.open_amount, 0) = 0)
                       or (:state = 'OPEN' and r.open_amount > 0)
                       or (:state = 'OVERDUE' and r.open_amount > 0 and b.due_date < :today))
                  and (cast(:q as varchar) is null or lower(b.bill_number) like :q or lower(b.supplier_ref) like :q or lower(s.name) like :q)
                """, "b.bill_date desc, b.id desc", Db.p("bid", CurrentUser.businessId(), "branch", branches.filter(), "supplier", supplierId,
                "state", Db.blank(state), "q", Db.like(q), "today", today()), page, size);
    }

    @GetMapping("/api/bills/summary")
    @Transactional(readOnly = true)
    public Map<String, Object> summary() {
        return db.one("""
                select coalesce(sum(r.open_amount), 0) as open_amount, count(*) filter (where r.open_amount > 0) as open_count,
                       coalesce(sum(r.open_amount) filter (where b.due_date < :today), 0) as overdue_amount,
                       count(*) filter (where r.open_amount > 0 and b.due_date < :today) as overdue_count,
                       coalesce(sum(r.open_amount) filter (where b.due_date between :today and cast(:today as date) + 7), 0) as due_soon_amount
                from supplier_bills b join open_bills r on r.bill_id = b.id
                where b.business_id = :bid and (cast(:branch as bigint) is null or b.branch_id = :branch)
                """, Db.p("bid", CurrentUser.businessId(), "branch", branches.filter(), "today", today()), IllegalStateException::new);
    }

    @PostMapping("/api/bills")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public Map<String, Object> createBill(@Valid @RequestBody BillRequest req) {
        AuthUser me = CurrentUser.get();
        BigDecimal net = Money.round(req.netAmount()), tax = Money.round(Money.nz(req.taxAmount())), total = net.add(tax);
        if (total.signum() == 0) throw ApiException.badRequest("EMPTY_BILL", "Enter the amount of the invoice");
        if (req.billDate().isAfter(today().plusDays(1))) {
            throw ApiException.badRequest("FUTURE_DATE", "The invoice date cannot be in the future").withKey("error.FUTURE_BILL_DATE");
        }
        if (req.purchaseOrderId() != null) {
            db.one("select id from purchase_orders where id = :id and business_id = :bid and supplier_id = :supplier",
                    Db.p("id", req.purchaseOrderId(), "bid", me.businessId(), "supplier", req.supplierId()),
                    () -> ApiException.notFound("Purchase order"));
        }
        String category = Db.blank(req.expenseCategory());
        Long account = req.openingBalance() ? ledger.account(me.businessId(), SystemAccount.OPENING_EQUITY)
                : category == null ? null : ledger.expenseAccount(me.businessId(), category);
        String number = db.nextNumber(me.businessId(), "BILL", "BILL");
        Map<String, Object> supplier = lock(req.supplierId());
        LocalDate due = req.dueDate() != null ? req.dueDate() : req.billDate().plusDays(((Number) supplier.get("paymentDays")).longValue());
        if (due.isBefore(req.billDate())) throw ApiException.badRequest("DUE_BEFORE_DATE", "The due date cannot be before the invoice date");
        Long branch = branches.current();
        long id = db.insert("""
                insert into supplier_bills (business_id, branch_id, bill_number, supplier_id, supplier_ref, purchase_order_id, account_id,
                                            bill_date, due_date, net_amount, tax_amount, total, note, user_id)
                values (:bid, :branch, :number, :supplier, :ref, :po, :account, :date, :due, :net, :tax, :total, :note, :uid)
                """, Db.p("bid", me.businessId(), "branch", branch, "number", number, "supplier", req.supplierId(), "ref", Db.blank(req.supplierRef()),
                "po", req.purchaseOrderId(), "account", account, "date", req.billDate(), "due", due, "net", net, "tax", tax, "total", total,
                "note", Db.blank(req.note()), "uid", me.userId()));
        record(supplier, branch, "BILL", total, null, number, null, id, null);
        postings.supplierBill(id, false);
        audit.record("BILL_RECORDED", "BILL", id, Map.of("number", number, "supplier", supplier.get("name"), "total", total));
        return Map.of("id", id, "billNumber", number, "total", total);
    }

    @PostMapping("/api/bills/{id}/void")
    @Transactional
    public Map<String, Object> voidBill(@PathVariable Long id, @Valid @RequestBody VoidRequest req) {
        Map<String, Object> b = db.one("""
                select * from supplier_bills where id = :id and business_id = :bid
                  and (cast(:branch as bigint) is null or branch_id = :branch) for update
                """, Db.p("id", id, "bid", CurrentUser.businessId(), "branch", CurrentUser.get().branchId()), () -> ApiException.notFound("Invoice"));
        if ((Boolean) b.get("voided")) throw ApiException.conflict("ALREADY_VOIDED", "This invoice is already voided").withKey("error.BILL_VOIDED");
        db.update("update supplier_bills set voided = true, void_reason = :reason where id = :id", Db.p("reason", req.reason().trim(), "id", id));
        record(lock(Db.id(b, "supplierId")), Db.id(b, "branchId"), "BILL_VOID", Db.dec(b, "total").negate(), null,
                (String) b.get("billNumber"), req.reason().trim(), id, null);
        postings.supplierBill(id, true);
        audit.record("BILL_VOIDED", "BILL", id, Map.of("number", b.get("billNumber"), "reason", req.reason().trim()));
        return Map.of("id", id, "voided", true);
    }

    // ---------------------------------------------------------------- Payments and statement

    @PostMapping("/api/suppliers/{id}/payments")
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasAuthority('SUPPLIER_PAYMENTS')")
    @Transactional
    public Map<String, Object> pay(@PathVariable Long id, @Valid @RequestBody PaymentRequest req) {
        Long account = ledger.moneyAccount(CurrentUser.businessId(), req.accountId());
        Map<String, Object> s = lock(id);
        BigDecimal amount = Money.round(req.amount()), owed = Db.dec(s, "balance");
        if (amount.compareTo(owed) > 0) {
            throw ApiException.badRequest("OVERPAYMENT", "You owe " + s.get("name") + " only " + owed.max(Money.zero()) + ". Record their invoice first.")
                    .withKey("error.OVERPAYMENT_SUPPLIER").withArgs(s.get("name"), owed.max(Money.zero()).toPlainString());
        }
        Long entry = record(s, branches.current(), "PAYMENT", amount.negate(), account, Db.blank(req.reference()), Db.blank(req.note()), null, null);
        postings.supplierPayment(entry);
        audit.record("SUPPLIER_PAID", "SUPPLIER", id, Map.of("supplier", s.get("name"), "amount", amount));
        return statement(id);
    }

    @GetMapping("/api/suppliers/{id}/statement")
    @Transactional(readOnly = true)
    public Map<String, Object> statement(@PathVariable Long id) {
        var p = Db.p("id", id, "bid", CurrentUser.businessId());
        Map<String, Object> s = db.one("select id, name, phone, email, balance, payment_days from suppliers where id = :id and business_id = :bid", p,
                () -> ApiException.notFound("Supplier"));
        s.put("entries", db.rows("""
                select l.id, l.type, l.amount, l.balance_after, l.reference, l.note, l.created_at, a.name as account_name, u.full_name as user_name
                from supplier_ledger l left join accounts a on a.id = l.account_id join users u on u.id = l.user_id
                where l.supplier_id = :id and l.business_id = :bid order by l.id desc limit 300
                """, p));
        s.putAll(db.one("""
                select coalesce(sum(total_cost), 0) as received_total, count(*) as receipt_count, max(created_at) as last_receipt_at
                from goods_receipts where supplier_id = :id and business_id = :bid
                """, p, IllegalStateException::new));
        return s;
    }

    // ---------------------------------------------------------------- Goods received and returned

    @GetMapping("/api/goods-receipts")
    @Transactional(readOnly = true)
    public PageResponse<Map<String, Object>> receipts(@RequestParam(required = false) Long supplierId, @RequestParam(required = false) Long purchaseOrderId,
                                                      @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "25") int size) {
        return withItems(db.page("""
                select g.id, g.receipt_number, g.purchase_order_id, o.po_number, g.supplier_id, s.name as supplier_name, b.name as branch_name,
                       g.total_cost, g.items, u.full_name as user_name, g.created_at
                """, """
                from goods_receipts g join purchase_orders o on o.id = g.purchase_order_id join suppliers s on s.id = g.supplier_id
                join branches b on b.id = g.branch_id join users u on u.id = g.user_id
                where g.business_id = :bid and (cast(:branch as bigint) is null or g.branch_id = :branch)
                  and (cast(:supplier as bigint) is null or g.supplier_id = :supplier)
                  and (cast(:po as bigint) is null or g.purchase_order_id = :po)
                """, "g.id desc", Db.p("bid", CurrentUser.businessId(), "branch", branches.filter(), "supplier", supplierId,
                "po", purchaseOrderId), page, size));
    }

    @GetMapping("/api/purchase-returns")
    @Transactional(readOnly = true)
    public PageResponse<Map<String, Object>> returns(@RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "25") int size) {
        return withItems(db.page("""
                select r.id, r.return_number, r.supplier_id, s.name as supplier_name, r.reason, r.total, r.items, b.name as branch_name,
                       u.full_name as user_name, r.created_at
                """, """
                from purchase_returns r join suppliers s on s.id = r.supplier_id join branches b on b.id = r.branch_id join users u on u.id = r.user_id
                where r.business_id = :bid and (cast(:branch as bigint) is null or r.branch_id = :branch)
                """, "r.id desc", Db.p("bid", CurrentUser.businessId(), "branch", branches.filter()), page, size));
    }

    /** Sends goods back: they leave stock and their cost comes off what the supplier is owed. */
    @PostMapping("/api/purchase-returns")
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasAuthority('PURCHASING')")
    @Transactional
    public Map<String, Object> returnGoods(@Valid @RequestBody ReturnRequest req) {
        AuthUser me = CurrentUser.get();
        Set<Long> ids = req.items().stream().map(ReturnLine::productId).collect(Collectors.toSet());
        if (ids.size() != req.items().size()) {
            throw ApiException.badRequest("DUPLICATE_LINE", "Each product can appear only once").withKey("error.DUPLICATE_LINE_ORDER");
        }
        Map<Long, Product> locked = products.lockAll(me.businessId(), ids).stream().collect(Collectors.toMap(Product::getId, Function.identity()));
        if (locked.size() != ids.size()) throw ApiException.notFound("Product");
        String number = db.nextNumber(me.businessId(), "PURCHASE_RETURN", "PR");
        Map<String, Object> supplier = lock(req.supplierId());
        Long branch = branches.current();
        BigDecimal total = Money.zero();
        List<Map<String, Object>> items = new ArrayList<>();
        for (ReturnLine l : req.items()) {
            Product p = locked.get(l.productId());
            StockMovement m = inventory.applyMovement(p, branch, -l.quantity(), MovementType.PURCHASE_RETURN,
                    InventoryService.Source.of(number + " · " + supplier.get("name"))).movement();
            postings.movement(m.getId(), SystemAccount.GOODS_NOT_BILLED, l.unitCost());
            total = total.add(Money.round(l.unitCost().multiply(BigDecimal.valueOf(l.quantity()))));
            items.add(Map.of("product", p.getName(), "quantity", l.quantity(), "unitCost", l.unitCost()));
        }
        long id = db.insert("""
                insert into purchase_returns (business_id, branch_id, return_number, supplier_id, reason, total, items, user_id)
                values (:bid, :branch, :number, :supplier, :reason, :total, :items, :uid)
                """, Db.p("bid", me.businessId(), "branch", branch, "number", number, "supplier", req.supplierId(), "reason", req.reason().trim(),
                "total", total, "items", json(items), "uid", me.userId()));
        if (total.signum() > 0) {
            record(supplier, branch, "RETURN", total.negate(), null, number, req.reason().trim(), null, id);
            postings.purchaseReturn(id);
        }
        audit.record("GOODS_RETURNED", "PURCHASE_RETURN", id, Map.of("number", number, "supplier", supplier.get("name"), "total", total));
        return Map.of("id", id, "returnNumber", number, "total", total);
    }

    // ---------------------------------------------------------------- Helpers

    private Map<String, Object> lock(Long supplierId) {
        return db.one("select id, name, balance, payment_days from suppliers where id = :id and business_id = :bid for update",
                Db.p("id", supplierId, "bid", CurrentUser.businessId()), () -> ApiException.notFound("Supplier"));
    }

    private Long record(Map<String, Object> supplier, Long branch, String type, BigDecimal amount, Long account, String reference, String note,
                        Long billId, Long returnId) {
        AuthUser me = CurrentUser.get();
        BigDecimal after = Db.dec(supplier, "balance").add(amount);
        db.update("update suppliers set balance = :after, updated_at = now() where id = :id", Db.p("after", after, "id", supplier.get("id")));
        return db.insert("""
                insert into supplier_ledger (business_id, branch_id, supplier_id, type, amount, balance_after, account_id, reference, note,
                                             bill_id, return_id, user_id)
                values (:bid, :branch, :supplier, :type, :amount, :after, :account, :reference, :note, :bill, :return, :uid)
                """, Db.p("bid", me.businessId(), "branch", branch, "supplier", supplier.get("id"), "type", type, "amount", amount, "after", after,
                "account", account, "reference", reference, "note", note, "bill", billId, "return", returnId, "uid", me.userId()));
    }

    private LocalDate today() {
        return LocalDate.now(businesses.zone(CurrentUser.businessId()));
    }

    /** Sends the stored item lists as JSON arrays rather than as text. */
    private PageResponse<Map<String, Object>> withItems(PageResponse<Map<String, Object>> page) {
        page.content().forEach(r -> r.compute("items", (k, v) -> {
            try {
                return mapper.readTree((String) v);
            } catch (JsonProcessingException e) {
                throw new IllegalStateException(e);
            }
        }));
        return page;
    }

    private String json(Object value) {
        try {
            return mapper.writeValueAsString(value);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
    }
}
