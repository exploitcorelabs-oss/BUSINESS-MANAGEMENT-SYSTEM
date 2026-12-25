package com.bms.sale;

import com.bms.audit.AuditService;
import com.bms.branch.BranchContext;
import com.bms.business.Business;
import com.bms.business.BusinessService;
import com.bms.common.*;
import com.bms.product.Product;
import com.bms.product.ProductRepository;
import com.bms.security.AuthUser;
import com.bms.security.CurrentUser;
import com.bms.security.Permission;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * Quotations and customer orders. They promise a price and hold no stock; money and stock only move when one is
 * turned into an invoice, which is an ordinary sale on the customer's account.
 */
@Service
public class DocumentService {
    private static final Set<String> OPEN = Set.of("DRAFT", "SENT", "ACCEPTED", "CONFIRMED");

    private final Db db;
    private final ProductRepository products;
    private final BusinessService businesses;
    private final BranchContext branches;
    private final SaleService sales;
    private final AuditService audit;

    public DocumentService(Db db, ProductRepository products, BusinessService businesses, BranchContext branches,
                           SaleService sales, AuditService audit) {
        this.db = db;
        this.products = products;
        this.businesses = businesses;
        this.branches = branches;
        this.sales = sales;
        this.audit = audit;
    }

    public record LineRequest(@NotNull Long productId, @NotNull @Min(1) @Max(100_000) Integer quantity,
                              @NotNull @DecimalMin("0.00") @Digits(integer = 12, fraction = 2) BigDecimal unitPrice,
                              @DecimalMin("0.00") @Digits(integer = 12, fraction = 2) BigDecimal discount) {}
    public record DocumentRequest(@NotNull @Pattern(regexp = "QUOTE|ORDER") String type, @NotNull Long customerId,
                                  LocalDate dueDate, @Size(max = 1000) String note,
                                  @NotEmpty @Size(max = 300) List<@Valid @NotNull LineRequest> items) {}
    public record InvoiceRequest(@NotNull UUID clientRequestId, @NotNull Long customerId, LocalDate dueDate,
                                 @Size(max = 500) String note, @NotEmpty @Size(max = 300) List<@Valid @NotNull LineRequest> items) {}
    public record ConvertRequest(@NotNull UUID clientRequestId, LocalDate dueDate) {}

    @Transactional
    public Map<String, Object> create(DocumentRequest req) {
        AuthUser me = CurrentUser.get();
        customer(req.customerId());
        boolean quote = req.type().equals("QUOTE");
        Totals t = price(req.items());
        String number = db.nextNumber(me.businessId(), req.type(), quote ? "QT" : "SO");
        long id = db.insert("""
                insert into sales_documents (business_id, branch_id, type, number, customer_id, status, issue_date, due_date,
                                             subtotal, discount_total, tax_total, total, note, user_id)
                values (:bid, :branch, :type, :number, :customer, :status, :today, :due, :subtotal, :discount, :tax, :total, :note, :uid)
                """, t.params().addValue("bid", me.businessId()).addValue("branch", branches.current()).addValue("type", req.type())
                .addValue("number", number).addValue("customer", req.customerId()).addValue("status", quote ? "DRAFT" : "CONFIRMED")
                .addValue("today", today()).addValue("due", req.dueDate()).addValue("note", Db.blank(req.note())).addValue("uid", me.userId()));
        insertItems(id, t);
        audit.record(req.type() + "_CREATED", "SALES_DOCUMENT", id, Map.of("number", number, "total", t.total));
        return get(id);
    }

    @Transactional
    public Map<String, Object> update(Long id, DocumentRequest req) {
        Map<String, Object> d = open(id);
        if (!d.get("type").equals(req.type())) throw ApiException.badRequest("TYPE_FIXED", "The type of a document cannot change");
        customer(req.customerId());
        Totals t = price(req.items());
        db.update("""
                update sales_documents set customer_id = :customer, due_date = :due, note = :note, subtotal = :subtotal,
                       discount_total = :discount, tax_total = :tax, total = :total, updated_at = now() where id = :id
                """, t.params().addValue("customer", req.customerId()).addValue("due", req.dueDate())
                .addValue("note", Db.blank(req.note())).addValue("id", id));
        db.update("delete from sales_document_items where document_id = :id", Db.p("id", id));
        insertItems(id, t);
        audit.record(req.type() + "_UPDATED", "SALES_DOCUMENT", id, Map.of("number", d.get("number"), "total", t.total));
        return get(id);
    }

    @Transactional
    public Map<String, Object> setStatus(Long id, String status) {
        Map<String, Object> d = open(id);
        boolean allowed = d.get("type").equals("QUOTE") ? Set.of("SENT", "ACCEPTED", "DECLINED", "CANCELLED").contains(status)
                : status.equals("CANCELLED");
        if (!allowed) throw ApiException.badRequest("INVALID_STATUS", "This document cannot get that status");
        db.update("update sales_documents set status = :status, updated_at = now() where id = :id", Db.p("status", status, "id", id));
        audit.record(d.get("type") + "_" + status, "SALES_DOCUMENT", id, Map.of("number", d.get("number")));
        return get(id);
    }

    /** Turns a quotation the customer agreed to into an order with the same lines. */
    @Transactional
    public Map<String, Object> toOrder(Long id) {
        Map<String, Object> d = open(id);
        if (!d.get("type").equals("QUOTE")) throw ApiException.badRequest("NOT_A_QUOTE", "Only a quotation can become an order");
        String number = db.nextNumber(CurrentUser.businessId(), "ORDER", "SO");
        long order = db.insert("""
                insert into sales_documents (business_id, branch_id, type, number, customer_id, status, issue_date, subtotal,
                                             discount_total, tax_total, total, note, user_id)
                select business_id, branch_id, 'ORDER', :number, customer_id, 'CONFIRMED', :today, subtotal, discount_total,
                       tax_total, total, note, :uid from sales_documents where id = :id
                """, Db.p("number", number, "today", today(), "uid", CurrentUser.get().userId(), "id", id));
        db.update("""
                insert into sales_document_items (document_id, product_id, product_name, quantity, unit_price, discount_amount, tax_rate, tax_amount, line_total)
                select :order, product_id, product_name, quantity, unit_price, discount_amount, tax_rate, tax_amount, line_total
                from sales_document_items where document_id = :id order by id
                """, Db.p("order", order, "id", id));
        db.update("update sales_documents set status = 'CONVERTED', order_id = :order, updated_at = now() where id = :id", Db.p("order", order, "id", id));
        audit.record("ORDER_CREATED", "SALES_DOCUMENT", order, Map.of("number", number, "from", d.get("number")));
        return get(order);
    }

    /** Invoices a quotation or order at the prices on it. */
    @Transactional
    public Sale invoice(Long id, ConvertRequest req) {
        Map<String, Object> d = open(id);
        List<LineRequest> items = items(id).stream().map(i -> new LineRequest(Db.id(i, "productId"),
                ((Number) i.get("quantity")).intValue(), Db.dec(i, "unitPrice"), Db.dec(i, "discountAmount"))).toList();
        Sale sale;
        try {
            sale = invoice(new InvoiceRequest(req.clientRequestId(), Db.id(d, "customerId"), req.dueDate(), (String) d.get("note"), items),
                    Db.dec(d, "total"));
        } catch (ApiException e) {
            if (!e.getCode().equals("PRICE_CHANGED")) throw e;
            throw ApiException.conflict("DOCUMENT_OUTDATED", "Tax settings changed since this was written. Open it, check the total and save it again.");
        }
        db.update("update sales_documents set status = 'CONVERTED', sale_id = :sale, updated_at = now() where id = :id", Db.p("sale", sale.getId(), "id", id));
        return sale;
    }

    @Transactional
    public Sale invoice(InvoiceRequest req) {
        return invoice(req, null);
    }

    private Sale invoice(InvoiceRequest req, BigDecimal expectedTotal) {
        distinct(req.items());
        LocalDate due = req.dueDate() != null ? req.dueDate() : today().plusDays(businesses.current().getInvoiceTermsDays());
        if (due.isBefore(today())) throw ApiException.badRequest("DUE_IN_PAST", "The due date cannot be in the past");
        Map<Long, BigDecimal> prices = req.items().stream().collect(Collectors.toMap(LineRequest::productId, LineRequest::unitPrice));
        String note = Db.blank(req.note());
        return sales.create(new SaleDtos.CreateSaleRequest(req.clientRequestId(), req.customerId(),
                req.items().stream().map(i -> new SaleDtos.SaleItemRequest(i.productId(), i.quantity(), i.discount())).toList(),
                List.of(), expectedTotal, note == null ? null : note.substring(0, Math.min(note.length(), 500))),
                new SaleService.InvoiceTerms(due), prices);
    }

    @Transactional(readOnly = true)
    public PageResponse<Map<String, Object>> search(String type, String status, Long customerId, String q, int page, int size) {
        return db.page("""
                select d.id, d.type, d.number, d.status, d.issue_date, d.due_date, d.total, d.customer_id, c.name as customer_name,
                       u.full_name as user_name, d.sale_id, s.receipt_number as invoice_number, d.order_id, o.number as order_number
                """, """
                from sales_documents d join customers c on c.id = d.customer_id join users u on u.id = d.user_id
                left join sales s on s.id = d.sale_id left join sales_documents o on o.id = d.order_id
                where d.business_id = :bid and d.type = :type
                  and (cast(:branch as bigint) is null or d.branch_id = :branch)
                  and (cast(:only as bigint) is null or d.user_id = :only)
                  and (cast(:status as varchar) is null or d.status = :status
                       or (:status = 'OPEN' and d.status in ('DRAFT', 'SENT', 'ACCEPTED', 'CONFIRMED')))
                  and (cast(:customer as bigint) is null or d.customer_id = :customer)
                  and (cast(:q as varchar) is null or lower(d.number) like :q or lower(c.name) like :q)
                """, "d.created_at desc, d.id desc", Db.p("bid", CurrentUser.businessId(), "type", type, "branch", branches.filter(),
                "only", onlyMine(), "status", Db.blank(status), "customer", customerId, "q", Db.like(q)), page, size);
    }

    @Transactional(readOnly = true)
    public Map<String, Object> get(Long id) {
        Map<String, Object> d = db.one("""
                select d.*, c.name as customer_name, c.company as customer_company, c.address as customer_address, c.phone as customer_phone,
                       c.email as customer_email, c.tax_number as customer_tax_number, u.full_name as user_name, b.name as branch_name,
                       s.receipt_number as invoice_number, o.number as order_number
                from sales_documents d join customers c on c.id = d.customer_id join users u on u.id = d.user_id
                join branches b on b.id = d.branch_id left join sales s on s.id = d.sale_id left join sales_documents o on o.id = d.order_id
                where d.id = :id and d.business_id = :bid and (cast(:branch as bigint) is null or d.branch_id = :branch)
                  and (cast(:only as bigint) is null or d.user_id = :only)
                """, Db.p("id", id, "bid", CurrentUser.businessId(), "branch", CurrentUser.get().branchId(), "only", onlyMine()),
                () -> ApiException.notFound("Document"));
        d.put("items", items(id));
        return d;
    }

    private static Long onlyMine() {
        AuthUser me = CurrentUser.get();
        return me.can(Permission.SALES_VIEW_ALL) ? null : me.userId();
    }

    private List<Map<String, Object>> items(Long id) {
        return db.rows("select * from sales_document_items where document_id = :id order by id", Db.p("id", id));
    }

    /** The document, locked, provided it can still change. */
    private Map<String, Object> open(Long id) {
        Map<String, Object> d = get(id);
        String status = (String) db.one("select status from sales_documents where id = :id for update", Db.p("id", id),
                IllegalStateException::new).get("status");
        if (!OPEN.contains(status)) throw ApiException.conflict("DOCUMENT_CLOSED", "This document is closed and cannot change");
        return d;
    }

    private void customer(Long id) {
        db.one("select id from customers where id = :id and business_id = :bid", Db.p("id", id, "bid", CurrentUser.businessId()),
                () -> ApiException.badRequest("UNKNOWN_CUSTOMER", "The selected customer was not found"));
    }

    private LocalDate today() {
        return LocalDate.now(businesses.zone(CurrentUser.businessId()));
    }

    private static void distinct(List<LineRequest> items) {
        if (items.stream().map(LineRequest::productId).distinct().count() != items.size()) {
            throw ApiException.badRequest("DUPLICATE_LINE", "Each product can appear only once").withKey("error.DUPLICATE_LINE_ORDER");
        }
    }

    private static final class Totals {
        final List<Map.Entry<Product, LineRequest>> lines = new ArrayList<>();
        final List<LineMath> amounts = new ArrayList<>();
        BigDecimal subtotal = Money.zero(), discount = Money.zero(), tax = Money.zero(), total = Money.zero();

        org.springframework.jdbc.core.namedparam.MapSqlParameterSource params() {
            return Db.p("subtotal", subtotal, "discount", discount, "tax", tax, "total", total);
        }
    }

    private Totals price(List<LineRequest> items) {
        distinct(items);
        Business b = businesses.current();
        Map<Long, Product> found = products.findAllById(items.stream().map(LineRequest::productId).toList()).stream()
                .filter(p -> p.getBusinessId().equals(b.getId())).collect(Collectors.toMap(Product::getId, Function.identity()));
        Totals t = new Totals();
        for (LineRequest i : items) {
            Product p = found.get(i.productId());
            if (p == null) throw ApiException.badRequest("UNKNOWN_PRODUCT", "A product on the order was not found").withKey("error.UNKNOWN_PRODUCT_ORDER");
            LineMath m = LineMath.of(i.unitPrice(), i.quantity(), Money.round(Money.nz(i.discount())), p.getTaxRate(), b.isPricesIncludeTax());
            if (m.discount().compareTo(m.gross()) > 0) {
                throw ApiException.badRequest("DISCOUNT_TOO_LARGE", "The discount on \"" + p.getName() + "\" is more than its price").withArgs(p.getName());
            }
            t.lines.add(Map.entry(p, i));
            t.amounts.add(m);
            t.subtotal = t.subtotal.add(m.gross());
            t.discount = t.discount.add(m.discount());
            t.tax = t.tax.add(m.tax());
            t.total = t.total.add(m.total());
        }
        return t;
    }

    private void insertItems(long id, Totals t) {
        for (int i = 0; i < t.lines.size(); i++) {
            Product p = t.lines.get(i).getKey();
            LineRequest l = t.lines.get(i).getValue();
            LineMath m = t.amounts.get(i);
            db.update("""
                    insert into sales_document_items (document_id, product_id, product_name, quantity, unit_price, discount_amount, tax_rate, tax_amount, line_total)
                    values (:doc, :product, :name, :quantity, :price, :discount, :rate, :tax, :total)
                    """, Db.p("doc", id, "product", p.getId(), "name", p.getName(), "quantity", l.quantity(), "price", l.unitPrice(),
                    "discount", m.discount(), "rate", p.getTaxRate(), "tax", m.tax(), "total", m.total()));
        }
    }
}
