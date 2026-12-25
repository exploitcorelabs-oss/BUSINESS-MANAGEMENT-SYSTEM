package com.bms.accounting;

import com.bms.accounting.LedgerService.Lines;
import com.bms.common.Db;
import com.bms.common.Money;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;

import static com.bms.accounting.SystemAccount.*;

/**
 * Turns transactions into journal entries. Each method reads the saved transaction, so live posting and the
 * one-time backfill of older records give the same result.
 */
@Service
@Transactional(propagation = Propagation.MANDATORY)
public class PostingService {
    private final Db db;
    private final LedgerService ledger;

    public PostingService(Db db, LedgerService ledger) {
        this.db = db;
        this.ledger = ledger;
    }

    /** Dr money or customer, Dr discounts · Cr sales, Cr tax; and Dr cost of sales · Cr stock. */
    public void sale(Long saleId) {
        Map<String, Object> s = row("sales", saleId);
        Long bid = Db.id(s, "businessId");
        BigDecimal discount = Db.dec(s, "discountTotal"), tax = Db.dec(s, "taxTotal");
        Lines l = new Lines();
        for (Map<String, Object> p : db.rows("select method, sum(amount) as amount from sale_payments where sale_id = :id group by method order by method",
                Db.p("id", saleId))) {
            l.debit(ledger.account(bid, methodAccount((String) p.get("method"))), Db.dec(p, "amount"));
        }
        l.debit(ledger.account(bid, DISCOUNTS), discount);
        l.credit(ledger.account(bid, SALES), Db.dec(s, "total").add(discount).subtract(tax));
        l.credit(ledger.account(bid, TAX_PAYABLE), tax);
        BigDecimal cost = movementValue("sale_id = :id and type = 'SALE'", saleId).negate();
        l.debit(ledger.account(bid, COST_OF_SALES), cost).credit(ledger.account(bid, INVENTORY), cost);
        ledger.post(bid, Db.id(s, "branchId"), day(bid, s, "createdAt"), "SALE", saleId, (String) s.get("receiptNumber"),
                Db.id(s, "cashierId"), l);
    }

    public void refund(Long refundId) {
        Map<String, Object> r = db.one("""
                select r.*, s.branch_id, s.receipt_number from refunds r join sales s on s.id = r.sale_id where r.id = :id
                """, Db.p("id", refundId), IllegalStateException::new);
        Long bid = Db.id(r, "businessId");
        BigDecimal total = Db.dec(r, "total"), tax = Db.dec(r, "taxTotal");
        BigDecimal cost = movementValue("refund_id = :id and type = 'REFUND'", refundId);
        Lines l = new Lines()
                .debit(ledger.account(bid, RETURNS), total.subtract(tax))
                .debit(ledger.account(bid, TAX_PAYABLE), tax)
                .credit(ledger.account(bid, methodAccount((String) r.get("method"))), total)
                .debit(ledger.account(bid, INVENTORY), cost)
                .credit(ledger.account(bid, COST_OF_SALES), cost);
        ledger.post(bid, Db.id(r, "branchId"), day(bid, r, "createdAt"), "REFUND", refundId,
                r.get("refundNumber") + " · " + r.get("receiptNumber"), Db.id(r, "userId"), l);
    }

    /** A customer paying off what they owe. */
    public void customerPayment(Long ledgerId) {
        Map<String, Object> p = db.one("""
                select l.*, c.name, u.branch_id from customer_ledger l join customers c on c.id = l.customer_id
                join users u on u.id = l.user_id where l.id = :id
                """, Db.p("id", ledgerId), IllegalStateException::new);
        customerPayment(p, null);
    }

    public void customerPayment(Long ledgerId, Long branchId) {
        customerPayment(db.one("select l.*, c.name from customer_ledger l join customers c on c.id = l.customer_id where l.id = :id",
                Db.p("id", ledgerId), IllegalStateException::new), branchId);
    }

    private void customerPayment(Map<String, Object> p, Long branchId) {
        Long bid = Db.id(p, "businessId");
        BigDecimal amount = Db.dec(p, "amount").negate();
        Long branch = branchId != null ? branchId : p.get("branchId") != null ? Db.id(p, "branchId") : defaultBranch(bid);
        ledger.post(bid, branch, day(bid, p, "createdAt"), "CUSTOMER_PAYMENT", Db.id(p, "id"), (String) p.get("name"),
                Db.id(p, "userId"), new Lines()
                        .debit(ledger.account(bid, methodAccount((String) p.get("method"))), amount)
                        .credit(ledger.account(bid, RECEIVABLE), amount));
    }

    public void customerOpening(Long ledgerId, Long branchId) {
        Map<String, Object> p = row("customer_ledger", ledgerId);
        Long bid = Db.id(p, "businessId");
        ledger.post(bid, branchId, day(bid, p, "createdAt"), "CUSTOMER_OPENING", ledgerId, null, Db.id(p, "userId"), new Lines()
                .debit(ledger.account(bid, RECEIVABLE), Db.dec(p, "amount")).credit(ledger.account(bid, OPENING_EQUITY), Db.dec(p, "amount")));
    }

    public void expense(Long expenseId) {
        Map<String, Object> e = row("expenses", expenseId);
        expense(e, "EXPENSE", (LocalDate) e.get("expenseDate"), Db.dec(e, "amount"), Db.id(e, "userId"));
    }

    public void expenseVoid(Long expenseId) {
        Map<String, Object> e = row("expenses", expenseId);
        // Reversed on the expense's own date, so the period it was recorded in is right again.
        expense(e, "EXPENSE_VOID", (LocalDate) e.get("expenseDate"), Db.dec(e, "amount").negate(), Db.id(e, "voidedBy"));
    }

    private void expense(Map<String, Object> e, String type, LocalDate date, BigDecimal amount, Long userId) {
        Long bid = Db.id(e, "businessId");
        String category = (String) e.get("category");
        SystemAccount from = switch ((String) e.get("method")) {
            case "CASH" -> CASH;
            case "MOBILE_MONEY" -> MOBILE_MONEY;
            // Paying with a card takes the money from the bank.
            default -> BANK;
        };
        Object about = e.get("description") != null ? e.get("description") : e.get("paidTo");
        ledger.post(bid, Db.id(e, "branchId"), date, type, Db.id(e, "id"), category + (about == null ? "" : " · " + about),
                userId, new Lines().debit(ledger.expenseAccount(bid, category), amount).credit(ledger.account(bid, from), amount));
    }

    /**
     * A stock movement outside a sale or refund. price is what the other side of the entry is valued at when it
     * differs from the product's cost price; the difference goes to stock cost changes.
     */
    public void movement(Long movementId, SystemAccount other, BigDecimal price) {
        Map<String, Object> m = db.one("""
                select m.*, p.name from stock_movements m join products p on p.id = m.product_id where m.id = :id
                """, Db.p("id", movementId), IllegalStateException::new);
        Long bid = Db.id(m, "businessId");
        BigDecimal qty = BigDecimal.valueOf(((Number) m.get("quantityChange")).longValue());
        BigDecimal value = qty.multiply(Db.dec(m, "unitCost"));
        BigDecimal otherValue = price == null ? value : qty.multiply(price);
        ledger.post(bid, Db.id(m, "branchId"), day(bid, m, "createdAt"), "STOCK_" + m.get("type"), movementId,
                m.get("name") + (m.get("reason") == null ? "" : " · " + m.get("reason")), Db.id(m, "userId"), new Lines()
                        .debit(ledger.account(bid, INVENTORY), value)
                        .credit(ledger.account(bid, other), otherValue)
                        .debit(ledger.account(bid, COST_CHANGES), otherValue.subtract(value)));
    }

    /** Stock on hand is worth its cost price, so changing the price changes its value. */
    public void costChange(Long businessId, Long userId, Long productId, String product, BigDecimal before, BigDecimal after) {
        BigDecimal difference = Money.nz(after).subtract(Money.nz(before));
        for (Map<String, Object> s : db.rows("select branch_id, quantity from branch_stock where product_id = :id and quantity <> 0 order by branch_id",
                Db.p("id", productId))) {
            BigDecimal value = difference.multiply(new BigDecimal(s.get("quantity").toString()));
            ledger.post(businessId, Db.id(s, "branchId"), LocalDate.now(zone(businessId)), "COST_CHANGE", null, product, userId, new Lines()
                    .debit(ledger.account(businessId, INVENTORY), value).credit(ledger.account(businessId, COST_CHANGES), value));
        }
    }

    public void shiftDifference(Long shiftId) {
        Map<String, Object> s = db.one("""
                select c.*, u.full_name from cash_shifts c join users u on u.id = c.user_id where c.id = :id
                """, Db.p("id", shiftId), IllegalStateException::new);
        Long bid = Db.id(s, "businessId");
        BigDecimal variance = Db.dec(s, "variance");
        ledger.post(bid, Db.id(s, "branchId"), day(bid, s, "closedAt"), "SHIFT", shiftId, (String) s.get("fullName"),
                Db.id(s, "closedBy"), new Lines()
                        .debit(ledger.account(bid, CASH), variance).credit(ledger.account(bid, CASH_DIFFERENCES), variance));
    }

    /** Stock invoices settle goods received; the rest go to their expense account. A void posts the opposite. */
    public void supplierBill(Long billId, boolean voided) {
        Map<String, Object> b = row("supplier_bills", billId);
        Long bid = Db.id(b, "businessId");
        BigDecimal sign = voided ? BigDecimal.ONE.negate() : BigDecimal.ONE;
        Long to = b.get("accountId") != null ? Db.id(b, "accountId") : ledger.account(bid, GOODS_NOT_BILLED);
        ledger.post(bid, Db.id(b, "branchId"), (LocalDate) b.get("billDate"), voided ? "BILL_VOID" : "BILL", billId,
                (String) b.get("billNumber"), Db.id(b, "userId"), new Lines()
                        .debit(to, Db.dec(b, "netAmount").multiply(sign))
                        .debit(ledger.account(bid, TAX_RECOVERABLE), Db.dec(b, "taxAmount").multiply(sign))
                        .credit(ledger.account(bid, PAYABLE), Db.dec(b, "total").multiply(sign)));
    }

    public void supplierPayment(Long supplierLedgerId) {
        Map<String, Object> p = db.one("select l.*, s.name from supplier_ledger l join suppliers s on s.id = l.supplier_id where l.id = :id",
                Db.p("id", supplierLedgerId), IllegalStateException::new);
        Long bid = Db.id(p, "businessId");
        BigDecimal amount = Db.dec(p, "amount").negate();
        ledger.post(bid, Db.id(p, "branchId"), day(bid, p, "createdAt"), "SUPPLIER_PAYMENT", supplierLedgerId, (String) p.get("name"),
                Db.id(p, "userId"), new Lines().debit(ledger.account(bid, PAYABLE), amount).credit(Db.id(p, "accountId"), amount));
    }

    /** The goods left through their stock movements; this takes their value off what the supplier is owed. */
    public void purchaseReturn(Long returnId) {
        Map<String, Object> r = row("purchase_returns", returnId);
        Long bid = Db.id(r, "businessId");
        BigDecimal total = Db.dec(r, "total");
        ledger.post(bid, Db.id(r, "branchId"), day(bid, r, "createdAt"), "PURCHASE_RETURN", returnId, (String) r.get("returnNumber"),
                Db.id(r, "userId"), new Lines()
                        .debit(ledger.account(bid, PAYABLE), total).credit(ledger.account(bid, GOODS_NOT_BILLED), total));
    }

    public void payroll(Long runId, LocalDate date, Long branchId, Long userId) {
        Map<String, Object> r = db.one("""
                select r.business_id, r.account_id, to_char(r.period, 'YYYY-MM') as month, sum(p.base + p.allowances) as gross,
                       sum(p.deductions) as deductions, sum(p.net) as net
                from payroll_runs r join payslips p on p.run_id = r.id where r.id = :id group by r.id
                """, Db.p("id", runId), IllegalStateException::new);
        Long bid = Db.id(r, "businessId");
        ledger.post(bid, branchId, date, "PAYROLL", runId, (String) r.get("month"), userId, new Lines()
                .debit(ledger.account(bid, SALARIES), Db.dec(r, "gross"))
                .credit(ledger.account(bid, PAYROLL_DEDUCTIONS), Db.dec(r, "deductions"))
                .credit(Db.id(r, "accountId"), Db.dec(r, "net")));
    }

    /**
     * Posts everything recorded before the ledger existed, then one opening entry so that stock in the books equals
     * the stock on hand at today's cost prices.
     */
    public void backfill(Long businessId) {
        var p = Db.p("bid", businessId);
        for (Long id : ids("select id from stock_movements where business_id = :bid and type in ('INITIAL','RECEIVE','ADJUSTMENT') order by id", p)) {
            String type = (String) row("stock_movements", id).get("type");
            // How old deliveries were paid for was never recorded, so they count as money the owner put in.
            movement(id, type.equals("ADJUSTMENT") ? STOCK_ADJUSTMENTS : OPENING_EQUITY, null);
        }
        ids("select id from sales where business_id = :bid order by id", p).forEach(this::sale);
        ids("select id from refunds where business_id = :bid order by id", p).forEach(this::refund);
        ids("select id from customer_ledger where business_id = :bid and type = 'PAYMENT' order by id", p).forEach(this::customerPayment);
        ids("select id from expenses where business_id = :bid order by id", p).forEach(this::expense);
        ids("select id from expenses where business_id = :bid and voided order by id", p).forEach(this::expenseVoid);
        ids("select id from cash_shifts where business_id = :bid and status = 'CLOSED' order by id", p).forEach(this::shiftDifference);
        BigDecimal onHand = db.money("select sum(stock_quantity * coalesce(cost_price, 0)) from products where business_id = :bid", p);
        Long inventory = ledger.account(businessId, INVENTORY);
        BigDecimal booked = db.money("select sum(debit - credit) from journal_lines where account_id = :id", Db.p("id", inventory));
        BigDecimal gap = onHand.subtract(booked);
        ledger.post(businessId, defaultBranch(businessId), LocalDate.now(zone(businessId)), "OPENING", null,
                "Stock brought to current cost prices", null, new Lines()
                        .debit(inventory, gap).credit(ledger.account(businessId, OPENING_EQUITY), gap));
    }

    public static SystemAccount methodAccount(String method) {
        return switch (method) {
            case "CASH" -> CASH;
            case "CARD" -> CARD;
            case "MOBILE_MONEY" -> MOBILE_MONEY;
            case "CREDIT" -> RECEIVABLE;
            default -> BANK;
        };
    }

    public ZoneId zone(Long businessId) {
        return ZoneId.of((String) db.one("select timezone from businesses where id = :id", Db.p("id", businessId),
                IllegalStateException::new).get("timezone"));
    }

    private LocalDate day(Long businessId, Map<String, Object> row, String key) {
        return ((Instant) row.get(key)).atZone(zone(businessId)).toLocalDate();
    }

    private Long defaultBranch(Long businessId) {
        return db.count("select id from branches where business_id = :bid and is_default", Db.p("bid", businessId));
    }

    private BigDecimal movementValue(String where, Long id) {
        return db.money("select sum(quantity_change * unit_cost) from stock_movements where " + where, Db.p("id", id));
    }

    private Map<String, Object> row(String table, Long id) {
        return db.one("select * from " + table + " where id = :id", Db.p("id", id), IllegalStateException::new);
    }

    private List<Long> ids(String sql, org.springframework.jdbc.core.namedparam.MapSqlParameterSource p) {
        return db.rows(sql, p).stream().map(r -> Db.id(r, "id")).toList();
    }
}
