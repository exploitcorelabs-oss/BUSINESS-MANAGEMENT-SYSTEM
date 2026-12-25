package com.bms.report;

import com.bms.branch.BranchContext;
import com.bms.business.Business;
import com.bms.business.BusinessService;
import com.bms.common.DateRange;
import com.bms.common.Money;
import com.bms.sale.PaymentMethod;
import com.bms.security.CurrentUser;
import org.springframework.context.MessageSource;
import org.springframework.context.i18n.LocaleContextHolder;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.*;

/**
 * Report queries. Sales are counted by the time they were completed; refunds by the time they were issued, so a
 * refund of an older sale reduces the period in which it happened.
 */
@Service
@Transactional(readOnly = true)
public class ReportService {
    private final NamedParameterJdbcTemplate jdbc;
    private final BusinessService businesses;
    private final MessageSource messages;
    private final BranchContext branches;

    private static final String PROFIT_NOTE = "Estimate only. Uses the cost price recorded on each item at the time of sale, "
            + "excludes tax, and leaves out items sold without a cost price. Refunded quantities are removed from the "
            + "sales they belong to.";

    public ReportService(NamedParameterJdbcTemplate jdbc, BusinessService businesses, MessageSource messages,
                         BranchContext branches) {
        this.branches = branches;
        this.jdbc = jdbc;
        this.businesses = businesses;
        this.messages = messages;
    }

    private record Ctx(Business business, MapSqlParameterSource params) {}

    private Ctx ctx(LocalDate from, LocalDate to) {
        Business b = businesses.get(CurrentUser.businessId());
        DateRange range = DateRange.of(from, to, ZoneId.of(b.getTimezone()));
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("bid", b.getId())
                .addValue("from", Timestamp.from(range.fromOrMin()))
                .addValue("to", Timestamp.from(range.toOrMax()))
                .addValue("tz", b.getTimezone())
                .addValue("branch", branches.filter());
        return new Ctx(b, params);
    }

    public ReportDtos.Summary summary(LocalDate from, LocalDate to) {
        Ctx c = ctx(from, to);
        Map<String, Object> s = jdbc.queryForMap("""
                select count(*) as cnt, coalesce(sum(subtotal),0) as subtotal, coalesce(sum(discount_total),0) as discount,
                       coalesce(sum(tax_total),0) as tax, coalesce(sum(total),0) as total
                from sales where business_id = :bid and (cast(:branch as bigint) is null or branch_id = :branch)
                  and created_at >= :from and created_at < :to
                """, c.params());
        Map<String, Object> r = jdbc.queryForMap("""
                select count(*) as cnt, coalesce(sum(total),0) as total, coalesce(sum(tax_total),0) as tax
                from refunds where business_id = :bid and (cast(:branch as bigint) is null or (select x.branch_id from sales x where x.id = sale_id) = :branch)
                  and created_at >= :from and created_at < :to
                """, c.params());
        List<ReportDtos.MethodTotal> payments = methodTotals("""
                select p.method, count(*) as cnt, coalesce(sum(p.amount),0) as amount
                from sale_payments p join sales s on s.id = p.sale_id
                where s.business_id = :bid and (cast(:branch as bigint) is null or s.branch_id = :branch) and s.created_at >= :from and s.created_at < :to
                group by p.method
                """, c.params());
        List<ReportDtos.MethodTotal> refunds = methodTotals("""
                select method, count(*) as cnt, coalesce(sum(total),0) as amount
                from refunds where business_id = :bid and (cast(:branch as bigint) is null or (select x.branch_id from sales x where x.id = sale_id) = :branch)
                  and created_at >= :from and created_at < :to
                group by method
                """, c.params());
        List<ReportDtos.MethodTotal> net = new ArrayList<>();
        for (int i = 0; i < PaymentMethod.values().length; i++) {
            net.add(new ReportDtos.MethodTotal(PaymentMethod.values()[i], payments.get(i).count(),
                    payments.get(i).amount().subtract(refunds.get(i).amount())));
        }
        Map<String, Object> profit = jdbc.queryForMap("""
                select
                  coalesce(sum(case when i.cost_price is not null then
                      (i.line_total - i.tax_amount) * (i.quantity - i.refunded_quantity) / i.quantity
                      - i.cost_price * (i.quantity - i.refunded_quantity) end), 0) as profit,
                  coalesce(sum(case when i.cost_price is not null then
                      (i.line_total - i.tax_amount) * (i.quantity - i.refunded_quantity) / i.quantity end), 0) as with_cost,
                  coalesce(sum(case when i.cost_price is null then
                      (i.line_total - i.tax_amount) * (i.quantity - i.refunded_quantity) / i.quantity end), 0) as without_cost
                from sale_items i join sales s on s.id = i.sale_id
                where s.business_id = :bid and (cast(:branch as bigint) is null or s.branch_id = :branch) and s.created_at >= :from and s.created_at < :to
                """, c.params());
        Long lowStock = jdbc.queryForObject("""
                select count(*) from products where business_id = :bid and active and track_stock and stock_quantity <= low_stock_threshold
                """, c.params(), Long.class);

        // Expenses are counted by their own date, in the business's calendar.
        MapSqlParameterSource ep = new MapSqlParameterSource(c.params().getValues())
                .addValue("fromDate", from == null ? null : java.sql.Date.valueOf(from))
                .addValue("toDate", to == null ? null : java.sql.Date.valueOf(to));
        List<ReportDtos.ExpenseCategory> expenses = jdbc.query("""
                select category, sum(amount) as amount from expenses
                where business_id = :bid and not voided and (cast(:branch as bigint) is null or branch_id = :branch)
                  and (cast(:fromDate as date) is null or expense_date >= :fromDate)
                  and (cast(:toDate as date) is null or expense_date <= :toDate)
                group by category order by sum(amount) desc
                """, ep, (rs, i) -> new ReportDtos.ExpenseCategory(rs.getString("category"), Money.round(rs.getBigDecimal("amount"))));
        BigDecimal expensesTotal = expenses.stream().map(ReportDtos.ExpenseCategory::amount).reduce(Money.zero(), BigDecimal::add);
        BigDecimal collected = dec(jdbc.queryForObject("""
                select coalesce(-sum(amount), 0) from customer_ledger
                where business_id = :bid and type = 'PAYMENT' and created_at >= :from and created_at < :to
                """, c.params(), BigDecimal.class));
        BigDecimal outstanding = dec(jdbc.queryForObject(
                "select coalesce(sum(balance), 0) from customers where business_id = :bid and balance > 0",
                c.params(), BigDecimal.class));

        BigDecimal salesTotal = dec(s.get("total"));
        BigDecimal refundTotal = dec(r.get("total"));
        BigDecimal withoutCost = dec(profit.get("without_cost"));
        String note = messages.getMessage("report.profitNote", null, PROFIT_NOTE, LocaleContextHolder.getLocale());
        return new ReportDtos.Summary(from, to, c.business().getCurrency(), ((Number) s.get("cnt")).longValue(),
                dec(s.get("subtotal")), dec(s.get("discount")), dec(s.get("tax")), salesTotal,
                ((Number) r.get("cnt")).longValue(), refundTotal, dec(r.get("tax")), salesTotal.subtract(refundTotal),
                payments, refunds, net,
                new ReportDtos.ProfitEstimate(dec(profit.get("profit")), dec(profit.get("with_cost")), withoutCost, note),
                lowStock == null ? 0 : lowStock, expensesTotal, expenses,
                dec(profit.get("profit")).subtract(expensesTotal), collected, outstanding);
    }

    public List<ReportDtos.ProductSales> salesByProduct(LocalDate from, LocalDate to) {
        Ctx c = ctx(from, to);
        // Sold quantities by sale date; refunded quantities by refund date, joined per product.
        return jdbc.query("""
                with sold as (
                    select i.product_id, sum(i.quantity) as qty, sum(i.line_total) as amount
                    from sale_items i join sales s on s.id = i.sale_id
                    where s.business_id = :bid and (cast(:branch as bigint) is null or s.branch_id = :branch) and s.created_at >= :from and s.created_at < :to
                    group by i.product_id
                ), returned as (
                    select ri.product_id, sum(ri.quantity) as qty, sum(ri.amount) as amount
                    from refund_items ri join refunds r on r.id = ri.refund_id
                    where r.business_id = :bid and (cast(:branch as bigint) is null or (select x.branch_id from sales x where x.id = r.sale_id) = :branch)
                      and r.created_at >= :from and r.created_at < :to
                    group by ri.product_id
                )
                select p.id, p.name, p.barcode, p.category,
                       coalesce(sold.qty,0) as qty_sold, coalesce(returned.qty,0) as qty_returned,
                       coalesce(sold.amount,0) as sold_amount, coalesce(returned.amount,0) as returned_amount
                from products p
                left join sold on sold.product_id = p.id
                left join returned on returned.product_id = p.id
                where p.business_id = :bid and (sold.product_id is not null or returned.product_id is not null)
                order by coalesce(sold.qty,0) desc, p.name
                """, c.params(), (rs, i) -> {
            BigDecimal sold = Money.round(rs.getBigDecimal("sold_amount"));
            BigDecimal returned = Money.round(rs.getBigDecimal("returned_amount"));
            return new ReportDtos.ProductSales(rs.getLong("id"), rs.getString("name"), rs.getString("barcode"),
                    rs.getString("category"), rs.getLong("qty_sold"), rs.getLong("qty_returned"), sold, returned,
                    sold.subtract(returned));
        });
    }

    public List<ReportDtos.DailyTotal> daily(LocalDate from, LocalDate to) {
        Ctx c = ctx(from, to);
        Map<LocalDate, ReportDtos.DailyTotal> byDay = new TreeMap<>();
        jdbc.query("""
                select (created_at at time zone :tz)::date as day, count(*) as cnt, sum(total) as total
                from sales where business_id = :bid and (cast(:branch as bigint) is null or branch_id = :branch)
                  and created_at >= :from and created_at < :to
                group by 1
                """, c.params(), rs -> {
            LocalDate day = rs.getObject("day", LocalDate.class);
            byDay.put(day, new ReportDtos.DailyTotal(day, rs.getLong("cnt"), Money.round(rs.getBigDecimal("total")), Money.zero()));
        });
        jdbc.query("""
                select (created_at at time zone :tz)::date as day, sum(total) as total
                from refunds where business_id = :bid and (cast(:branch as bigint) is null or (select x.branch_id from sales x where x.id = sale_id) = :branch)
                  and created_at >= :from and created_at < :to
                group by 1
                """, c.params(), rs -> {
            LocalDate day = rs.getObject("day", LocalDate.class);
            ReportDtos.DailyTotal d = byDay.getOrDefault(day, new ReportDtos.DailyTotal(day, 0, Money.zero(), Money.zero()));
            byDay.put(day, new ReportDtos.DailyTotal(day, d.salesCount(), d.salesTotal(), Money.round(rs.getBigDecimal("total"))));
        });
        return new ArrayList<>(byDay.values());
    }

    public List<ReportDtos.StockRow> stock(boolean lowOnly) {
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("bid", CurrentUser.businessId())
                .addValue("lowOnly", lowOnly).addValue("branch", branches.filter());
        return jdbc.query("""
                select * from (
                    select p.id, p.name, p.barcode, p.category, p.low_stock_threshold, p.selling_price, p.cost_price,
                           case when cast(:branch as bigint) is null then p.stock_quantity
                                else coalesce((select quantity from branch_stock where branch_id = :branch and product_id = p.id), 0) end as stock_quantity
                    from products p where p.business_id = :bid and p.active and p.track_stock) x
                where :lowOnly = false or stock_quantity <= low_stock_threshold
                order by (stock_quantity <= low_stock_threshold) desc, name
                """, params, (rs, i) -> {
            int qty = rs.getInt("stock_quantity");
            int threshold = rs.getInt("low_stock_threshold");
            BigDecimal cost = rs.getBigDecimal("cost_price");
            return new ReportDtos.StockRow(rs.getLong("id"), rs.getString("name"), rs.getString("barcode"),
                    rs.getString("category"), qty, threshold, qty <= threshold, rs.getBigDecimal("selling_price"), cost,
                    cost == null ? null : Money.round(cost.multiply(BigDecimal.valueOf(Math.max(qty, 0)))));
        });
    }

    private List<ReportDtos.MethodTotal> methodTotals(String sql, MapSqlParameterSource params) {
        Map<PaymentMethod, ReportDtos.MethodTotal> m = new EnumMap<>(PaymentMethod.class);
        for (PaymentMethod method : PaymentMethod.values()) {
            m.put(method, new ReportDtos.MethodTotal(method, 0, Money.zero()));
        }
        jdbc.query(sql, params, rs -> {
            PaymentMethod method = PaymentMethod.valueOf(rs.getString("method"));
            m.put(method, new ReportDtos.MethodTotal(method, rs.getLong("cnt"), Money.round(rs.getBigDecimal("amount"))));
        });
        return new ArrayList<>(m.values());
    }

    private static BigDecimal dec(Object o) {
        return o == null ? Money.zero() : Money.round(new BigDecimal(o.toString()));
    }
}
