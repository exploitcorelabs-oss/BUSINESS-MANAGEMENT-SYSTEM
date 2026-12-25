package com.bms.dashboard;

import com.bms.accounting.StatementService;
import com.bms.branch.BranchContext;
import com.bms.business.Business;
import com.bms.business.BusinessService;
import com.bms.common.ApiException;
import com.bms.common.Db;
import com.bms.security.CurrentUser;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.LinkedHashMap;
import java.util.Map;

/** The owner's overview. Money figures come from the ledger, so they always agree with the statements. */
@RestController
public class DashboardController {
    private final Db db;
    private final StatementService statements;
    private final BranchContext branches;
    private final BusinessService businesses;

    public DashboardController(Db db, StatementService statements, BranchContext branches, BusinessService businesses) {
        this.db = db;
        this.statements = statements;
        this.branches = branches;
        this.businesses = businesses;
    }

    private static final String BRANCH = " and (cast(:branch as bigint) is null or %s = :branch) ";

    private MapSqlParameterSource params(LocalDate from, LocalDate to) {
        Business b = businesses.current();
        ZoneId zone = ZoneId.of(b.getTimezone());
        return Db.p("bid", b.getId(), "branch", branches.filter(), "tz", b.getTimezone(), "from", from, "to", to,
                "start", java.sql.Timestamp.from(from.atStartOfDay(zone).toInstant()),
                "end", java.sql.Timestamp.from(to.plusDays(1).atStartOfDay(zone).toInstant()), "today", LocalDate.now(zone));
    }

    @GetMapping("/api/dashboard")
    @PreAuthorize("hasAuthority('DASHBOARD')")
    @Transactional(readOnly = true)
    public Map<String, Object> overview(@RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
                                        @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        long days = ChronoUnit.DAYS.between(from, to) + 1;
        if (days < 1) throw ApiException.badRequest("INVALID_DATE_RANGE", "The start date must be on or before the end date");
        if (days > 1100) throw ApiException.badRequest("RANGE_TOO_LONG", "Choose a period of at most three years");
        MapSqlParameterSource p = params(from, to);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("from", from);
        out.put("to", to);
        out.put("current", figures(from, to));
        // The same number of days just before, for comparison.
        out.put("previous", figures(from.minusDays(days), from.minusDays(1)));

        out.put("receivable", db.one("""
                select coalesce(sum(r.open_amount), 0) as total, count(distinct r.customer_id) as customers,
                       coalesce(sum(r.open_amount) filter (where s.due_date < :today), 0) as overdue,
                       count(*) filter (where r.open_amount > 0 and s.kind = 'INVOICE') as invoices
                from open_receivables r left join sales s on s.id = r.sale_id where r.business_id = :bid and r.open_amount > 0
                """ + BRANCH.formatted("s.branch_id"), p, IllegalStateException::new));
        out.put("payable", db.one("""
                select coalesce(sum(r.open_amount), 0) as total, coalesce(sum(r.open_amount) filter (where b.due_date < :today), 0) as overdue
                from open_bills r join supplier_bills b on b.id = r.bill_id where r.business_id = :bid
                """ + BRANCH.formatted("b.branch_id"), p, IllegalStateException::new));
        out.put("cash", db.rows("""
                select a.name, a.system_key, coalesce(sum(l.debit - l.credit), 0) as balance
                from accounts a join journal_lines l on l.account_id = a.id join journal_entries e on e.id = l.entry_id
                where a.business_id = :bid and a.is_money
                """ + BRANCH.formatted("e.branch_id") + " group by a.id having sum(l.debit - l.credit) <> 0 order by a.code", p));
        out.put("stock", db.one("""
                select coalesce(sum(q * coalesce(cost_price, 0)), 0) as value, count(*) as products,
                       count(*) filter (where q <= low_stock_threshold and q > 0) as low, count(*) filter (where q <= 0) as out
                from (select p.cost_price, p.low_stock_threshold,
                             case when cast(:branch as bigint) is null then p.stock_quantity
                                  else coalesce((select quantity from branch_stock where branch_id = :branch and product_id = p.id), 0) end as q
                      from products p where p.business_id = :bid and p.active and p.track_stock) x
                """, p, IllegalStateException::new));

        // Days up to three months, months beyond that, with quiet days shown as zero.
        String unit = days > 92 ? "month" : "day";
        out.put("unit", unit);
        out.put("series", db.rows("""
                with buckets as (select generate_series(date_trunc('%1$s', cast(:from as date)), cast(:to as date), interval '1 %1$s')::date as bucket),
                lines as (
                    select date_trunc('%1$s', e.entry_date)::date as bucket,
                           sum(l.credit - l.debit) filter (where a.type = 'INCOME') as revenue,
                           sum(l.debit - l.credit) filter (where a.type = 'EXPENSE') as costs,
                           sum(l.debit) filter (where a.is_money and e.source_type not in ('TRANSFER', 'OPENING')) as money_in,
                           sum(l.credit) filter (where a.is_money and e.source_type not in ('TRANSFER', 'OPENING')) as money_out
                    from journal_entries e join journal_lines l on l.entry_id = e.id join accounts a on a.id = l.account_id
                    where e.business_id = :bid and e.entry_date between :from and :to %2$s group by 1)
                select b.bucket as date, coalesce(revenue, 0) as revenue, coalesce(costs, 0) as costs,
                       coalesce(money_in, 0) as money_in, coalesce(money_out, 0) as money_out
                from buckets b left join lines l on l.bucket = b.bucket order by 1
                """.formatted(unit, BRANCH.formatted("e.branch_id")), p));

        out.put("topProducts", db.rows("""
                select l.product_id, p.name, sum(l.quantity) as quantity, sum(l.amount - l.tax_amount) as revenue
                from sale_lines l join products p on p.id = l.product_id
                where l.business_id = :bid and l.created_at >= :start and l.created_at < :end
                """ + BRANCH.formatted("l.branch_id") + " group by l.product_id, p.name having sum(l.quantity) > 0 order by revenue desc limit 6", p));
        out.put("payments", db.rows("""
                select sp.method, sum(sp.amount) as amount, count(*) as count from sale_payments sp join sales s on s.id = sp.sale_id
                where s.business_id = :bid and s.created_at >= :start and s.created_at < :end
                """ + BRANCH.formatted("s.branch_id") + " group by sp.method order by amount desc", p));
        out.put("branches", db.rows("""
                select b.id, b.name, coalesce(sum(l.amount - l.tax_amount), 0) as revenue, coalesce(sum(l.amount - l.tax_amount - l.cost), 0) as gross_profit,
                       count(distinct l.sale_id) filter (where not l.returned) as sales
                from branches b left join sale_lines l on l.branch_id = b.id and l.created_at >= :start and l.created_at < :end
                where b.business_id = :bid and b.active and b.type = 'STORE'
                """ + BRANCH.formatted("b.id") + " group by b.id, b.name order by revenue desc", p));
        out.put("staff", db.rows("""
                select u.full_name as name, sum(l.amount - l.tax_amount) as revenue, count(distinct l.sale_id) filter (where not l.returned) as sales
                from sale_lines l join users u on u.id = l.cashier_id
                where l.business_id = :bid and l.created_at >= :start and l.created_at < :end
                """ + BRANCH.formatted("l.branch_id") + " group by u.id, u.full_name order by revenue desc limit 6", p));
        out.put("recent", db.rows("""
                select * from (
                    (select 'SALE' as kind, s.id, s.receipt_number as reference, c.name as party, s.total as amount, s.created_at
                     from sales s left join customers c on c.id = s.customer_id where s.business_id = :bid %1$s order by s.created_at desc limit 8)
                    union all
                    (select 'REFUND', s.id, r.refund_number, c.name, -r.total, r.created_at
                     from refunds r join sales s on s.id = r.sale_id left join customers c on c.id = s.customer_id
                     where r.business_id = :bid %1$s order by r.created_at desc limit 8)
                    union all
                    (select 'EXPENSE', e.id, e.category, e.paid_to, -e.amount, e.created_at
                     from expenses e where e.business_id = :bid and not e.voided %2$s order by e.created_at desc limit 8)
                    union all
                    (select 'SUPPLIER_PAYMENT', x.supplier_id, x.reference, s.name, x.amount, x.created_at
                     from supplier_ledger x join suppliers s on s.id = x.supplier_id
                     where x.business_id = :bid and x.type = 'PAYMENT' %3$s order by x.created_at desc limit 8)
                    union all
                    (select 'CUSTOMER_PAYMENT', x.customer_id, x.reference, c.name, -x.amount, x.created_at
                     from customer_ledger x join customers c on c.id = x.customer_id
                     where x.business_id = :bid and x.type = 'PAYMENT' and cast(:branch as bigint) is null order by x.created_at desc limit 8)
                ) t order by created_at desc limit 8
                """.formatted(BRANCH.formatted("s.branch_id"), BRANCH.formatted("e.branch_id"), BRANCH.formatted("x.branch_id")), p));
        return out;
    }

    private Map<String, Object> figures(LocalDate from, LocalDate to) {
        StatementService.ProfitLoss pl = statements.profitLoss(from, to);
        Map<String, Object> f = db.one("select count(*) as sales, coalesce(sum(total), 0) as sales_total from sales where business_id = :bid and created_at >= :start and created_at < :end"
                + BRANCH.formatted("branch_id"), params(from, to), IllegalStateException::new);
        f.put("revenue", pl.totalIncome());
        f.put("costOfSales", pl.totalCostOfSales());
        f.put("grossProfit", pl.grossProfit());
        f.put("expenses", pl.totalExpenses());
        f.put("netProfit", pl.netProfit());
        StatementService.CashFlow cash = statements.cashFlow(from, to);
        f.put("moneyIn", cash.moneyIn());
        f.put("moneyOut", cash.moneyOut());
        f.put("cashClosing", cash.closing());
        return f;
    }

    /** Someone's own day at work, for people who may not see the whole business. */
    @GetMapping("/api/my/day")
    @Transactional(readOnly = true)
    public Map<String, Object> myDay() {
        LocalDate today = LocalDate.now(businesses.zone(CurrentUser.businessId()));
        MapSqlParameterSource p = params(today, today).addValue("uid", CurrentUser.get().userId());
        Map<String, Object> out = db.one("""
                select count(*) as sales, coalesce(sum(total), 0) as total from sales
                where business_id = :bid and cashier_id = :uid and created_at >= :start and created_at < :end
                """, p, IllegalStateException::new);
        out.put("recent", db.rows("""
                select s.id, s.receipt_number, s.total, s.status, s.created_at, c.name as customer_name
                from sales s left join customers c on c.id = s.customer_id
                where s.business_id = :bid and s.cashier_id = :uid order by s.created_at desc limit 8
                """, p));
        return out;
    }
}
