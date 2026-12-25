package com.bms.report;

import com.bms.accounting.StatementService;
import com.bms.branch.BranchContext;
import com.bms.business.Business;
import com.bms.business.BusinessService;
import com.bms.common.ApiException;
import com.bms.common.Db;
import com.bms.common.Money;
import com.bms.security.AuthUser;
import com.bms.security.CurrentUser;
import com.bms.security.Permission;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.*;

/**
 * The reports centre. Each report is a table: columns with a type, rows, totals of the money and quantity columns,
 * and which columns to draw as a chart. The web app names the columns, so reports read in the user's language.
 */
@Service
@Transactional(readOnly = true)
public class ReportRunner {
    private final Db db;
    private final BusinessService businesses;
    private final BranchContext branches;
    private final StatementService statements;

    public ReportRunner(Db db, BusinessService businesses, BranchContext branches, StatementService statements) {
        this.db = db;
        this.businesses = businesses;
        this.branches = branches;
        this.statements = statements;
    }

    public enum Type { TEXT, DATE, MONTH, NUMBER, MONEY, PERCENT, CODE }
    public record Column(String key, Type type) {}
    /** kind is LINE, BAR or NONE; values are drawn against label. */
    public record Chart(String kind, String label, List<String> values) {}
    public record Report(String key, LocalDate from, LocalDate to, List<Column> columns, List<Map<String, Object>> rows,
                         Map<String, BigDecimal> totals, Chart chart) {}

    private record Def(Permission needs, String columns, Chart chart, String sql) {}

    private static final Chart NONE = new Chart("NONE", null, List.of());

    private static Chart bar(String label, String... values) { return new Chart("BAR", label, List.of(values)); }
    private static Chart line(String label, String... values) { return new Chart("LINE", label, List.of(values)); }

    /** Sold and returned lines in the period and branch; {@code %s} is the grouping. */
    private static final String LINES = """
             from sale_lines l %s
             where l.business_id = :bid and l.created_at >= :start and l.created_at < :end and (cast(:branch as bigint) is null or l.branch_id = :branch)
            """;
    private static final String SALES_SUMS = """
            sum(l.amount - l.tax_amount) filter (where not returned) as sales, -coalesce(sum(l.amount - l.tax_amount) filter (where returned), 0) as returns,
            sum(l.amount - l.tax_amount) as net_sales, sum(l.tax_amount) as tax, sum(l.amount - l.tax_amount - l.cost) as gross_profit,
            case when sum(l.amount - l.tax_amount) > 0 then round(100 * sum(l.amount - l.tax_amount - l.cost) / sum(l.amount - l.tax_amount), 1) end as margin
            """;
    private static final String SALES_COLUMNS = "sales:MONEY returns:MONEY netSales:MONEY tax:MONEY grossProfit:MONEY margin:PERCENT";

    private static final Map<String, Def> REPORTS = new LinkedHashMap<>();

    static {
        REPORTS.put("sales-by-day", new Def(null, "date:DATE saleCount:NUMBER " + SALES_COLUMNS, line("date", "netSales", "grossProfit"),
                "select (l.created_at at time zone :tz)::date as date, count(distinct l.sale_id) filter (where not returned) as sale_count, " + SALES_SUMS
                        + LINES.formatted("") + " group by 1 order by 1"));
        REPORTS.put("sales-by-month", new Def(null, "month:MONTH saleCount:NUMBER " + SALES_COLUMNS, bar("month", "netSales", "grossProfit"),
                "select date_trunc('month', l.created_at at time zone :tz)::date as month, count(distinct l.sale_id) filter (where not returned) as sale_count, " + SALES_SUMS
                        + LINES.formatted("") + " group by 1 order by 1"));
        REPORTS.put("sales-by-product", new Def(null, "product:TEXT category:TEXT quantity:NUMBER " + SALES_COLUMNS, bar("product", "netSales"),
                "select p.name as product, p.category, sum(l.quantity) as quantity, " + SALES_SUMS
                        + LINES.formatted("join products p on p.id = l.product_id") + " group by p.id order by net_sales desc"));
        REPORTS.put("sales-by-category", new Def(null, "category:TEXT quantity:NUMBER " + SALES_COLUMNS, bar("category", "netSales"),
                "select l.category, sum(l.quantity) as quantity, " + SALES_SUMS + LINES.formatted("") + " group by l.category order by net_sales desc"));
        REPORTS.put("sales-by-customer", new Def(null, "customer:TEXT saleCount:NUMBER " + SALES_COLUMNS, bar("customer", "netSales"),
                "select c.name as customer, count(distinct l.sale_id) filter (where not returned) as sale_count, " + SALES_SUMS
                        + LINES.formatted("left join customers c on c.id = l.customer_id") + " group by c.id, c.name order by net_sales desc"));
        REPORTS.put("sales-by-staff", new Def(null, "employee:TEXT saleCount:NUMBER " + SALES_COLUMNS, bar("employee", "netSales"),
                "select u.full_name as employee, count(distinct l.sale_id) filter (where not returned) as sale_count, " + SALES_SUMS
                        + LINES.formatted("join users u on u.id = l.cashier_id") + " group by u.id, u.full_name order by net_sales desc"));
        REPORTS.put("sales-by-branch", new Def(null, "branch:TEXT saleCount:NUMBER " + SALES_COLUMNS, bar("branch", "netSales", "grossProfit"),
                "select b.name as branch, count(distinct l.sale_id) filter (where not returned) as sale_count, " + SALES_SUMS
                        + LINES.formatted("join branches b on b.id = l.branch_id") + " group by b.id, b.name order by net_sales desc"));
        REPORTS.put("sales-by-hour", new Def(null, "hour:TEXT saleCount:NUMBER " + SALES_COLUMNS, bar("hour", "netSales"),
                "select to_char(l.created_at at time zone :tz, 'HH24:00') as hour, count(distinct l.sale_id) filter (where not returned) as sale_count, " + SALES_SUMS
                        + LINES.formatted("") + " group by 1 order by 1"));
        REPORTS.put("payment-methods", new Def(null, "method:CODE saleCount:NUMBER received:MONEY refunded:MONEY net:MONEY", bar("method", "net"), """
                select method, sum(n) as sale_count, sum(received) as received, sum(refunded) as refunded, sum(received - refunded) as net from (
                    select p.method, count(*) as n, sum(p.amount) as received, 0 as refunded from sale_payments p join sales s on s.id = p.sale_id
                    where s.business_id = :bid and s.created_at >= :start and s.created_at < :end and (cast(:branch as bigint) is null or s.branch_id = :branch) group by 1
                    union all
                    select r.method, 0, 0, sum(r.total) from refunds r join sales s on s.id = r.sale_id
                    where r.business_id = :bid and r.created_at >= :start and r.created_at < :end and (cast(:branch as bigint) is null or s.branch_id = :branch) group by 1
                ) x group by method order by net desc"""));
        REPORTS.put("discounts", new Def(null, "receipt:TEXT date:DATE employee:TEXT total:MONEY discount:MONEY", NONE, """
                select s.receipt_number as receipt, (s.created_at at time zone :tz)::date as date, u.full_name as employee, s.total, s.discount_total as discount
                from sales s join users u on u.id = s.cashier_id
                where s.business_id = :bid and s.discount_total > 0 and s.created_at >= :start and s.created_at < :end
                  and (cast(:branch as bigint) is null or s.branch_id = :branch) order by s.created_at desc"""));

        REPORTS.put("purchases-by-supplier", new Def(Permission.PURCHASING, "supplier:TEXT deliveries:NUMBER received:MONEY invoiced:MONEY returned:MONEY paid:MONEY owed:MONEY",
                bar("supplier", "received"), """
                select s.name as supplier, coalesce(g.n, 0) as deliveries, coalesce(g.total, 0) as received, coalesce(b.total, 0) as invoiced,
                       coalesce(l.returned, 0) as returned, coalesce(l.paid, 0) as paid, s.balance as owed
                from suppliers s
                left join (select supplier_id, count(*) as n, sum(total_cost) as total from goods_receipts where business_id = :bid and created_at >= :start and created_at < :end
                           and (cast(:branch as bigint) is null or branch_id = :branch) group by 1) g on g.supplier_id = s.id
                left join (select supplier_id, sum(total) as total from supplier_bills where business_id = :bid and not voided and bill_date between :from and :to
                           and (cast(:branch as bigint) is null or branch_id = :branch) group by 1) b on b.supplier_id = s.id
                left join (select supplier_id, -sum(amount) filter (where type = 'RETURN') as returned, -sum(amount) filter (where type = 'PAYMENT') as paid
                           from supplier_ledger where business_id = :bid and created_at >= :start and created_at < :end
                           and (cast(:branch as bigint) is null or branch_id = :branch) group by 1) l on l.supplier_id = s.id
                where s.business_id = :bid and (g.supplier_id is not null or b.supplier_id is not null or l.supplier_id is not null or s.balance <> 0)
                order by received desc, supplier"""));
        REPORTS.put("purchases-by-product", new Def(Permission.PURCHASING, "product:TEXT quantity:NUMBER cost:MONEY averageCost:MONEY", bar("product", "cost"), """
                select p.name as product, sum(m.quantity_change) as quantity, sum(j.amount) as cost, round(sum(j.amount) / nullif(sum(m.quantity_change), 0), 2) as average_cost
                from stock_movements m join products p on p.id = m.product_id
                join lateral (select coalesce(sum(l.credit - l.debit), 0) as amount from journal_entries e join journal_lines l on l.entry_id = e.id
                              join accounts a on a.id = l.account_id and a.system_key = 'GOODS_NOT_BILLED'
                              where e.business_id = :bid and e.source_type = 'STOCK_RECEIVE' and e.source_id = m.id) j on true
                where m.business_id = :bid and m.type = 'RECEIVE' and m.created_at >= :start and m.created_at < :end
                  and (cast(:branch as bigint) is null or m.branch_id = :branch) group by p.id order by cost desc"""));

        String stock = """
                select p.*, case when cast(:branch as bigint) is null then p.stock_quantity
                       else coalesce((select quantity from branch_stock where branch_id = :branch and product_id = p.id), 0) end as q
                from products p where p.business_id = :bid and p.active and p.track_stock""";
        REPORTS.put("stock-valuation", new Def(Permission.COSTS_VIEW, "product:TEXT category:TEXT stock:NUMBER costPrice:MONEY costValue:MONEY sellingPrice:MONEY retailValue:MONEY",
                bar("product", "costValue"), "select name as product, category, q as stock, cost_price, q * coalesce(cost_price, 0) as cost_value, selling_price, q * selling_price as retail_value from ("
                + stock + ") x order by cost_value desc"));
        REPORTS.put("stock-by-category", new Def(Permission.COSTS_VIEW, "category:TEXT products:NUMBER stock:NUMBER costValue:MONEY retailValue:MONEY", bar("category", "costValue"),
                "select category, count(*) as products, sum(q) as stock, sum(q * coalesce(cost_price, 0)) as cost_value, sum(q * selling_price) as retail_value from ("
                        + stock + ") x group by category order by cost_value desc"));
        REPORTS.put("low-stock", new Def(null, "product:TEXT category:TEXT stock:NUMBER alertLevel:NUMBER", NONE,
                "select name as product, category, q as stock, low_stock_threshold as alert_level from (" + stock + ") x where q <= low_stock_threshold order by q, name"));
        REPORTS.put("stock-movements", new Def(null, "product:TEXT opening:NUMBER received:NUMBER sold:NUMBER returned:NUMBER transfers:NUMBER corrections:NUMBER closing:NUMBER", NONE, """
                select p.name as product, coalesce(sum(m.quantity_change) filter (where m.created_at < :start), 0) as opening,
                       coalesce(sum(m.quantity_change) filter (where m.created_at >= :start and m.type in ('RECEIVE', 'INITIAL', 'PURCHASE_RETURN')), 0) as received,
                       coalesce(sum(m.quantity_change) filter (where m.created_at >= :start and m.type = 'SALE'), 0) as sold,
                       coalesce(sum(m.quantity_change) filter (where m.created_at >= :start and m.type = 'REFUND'), 0) as returned,
                       coalesce(sum(m.quantity_change) filter (where m.created_at >= :start and m.type in ('TRANSFER_IN', 'TRANSFER_OUT')), 0) as transfers,
                       coalesce(sum(m.quantity_change) filter (where m.created_at >= :start and m.type = 'ADJUSTMENT'), 0) as corrections,
                       sum(m.quantity_change) as closing
                from stock_movements m join products p on p.id = m.product_id
                where m.business_id = :bid and m.created_at < :end and (cast(:branch as bigint) is null or m.branch_id = :branch)
                group by p.id order by p.name"""));
        REPORTS.put("slow-stock", new Def(Permission.COSTS_VIEW, "product:TEXT stock:NUMBER costValue:MONEY lastSold:DATE", bar("product", "costValue"),
                "select product, stock, cost_value, last_sold from (select x.name as product, q as stock, q * coalesce(cost_price, 0) as cost_value, (select max(l.created_at at time zone :tz)::date from sale_lines l where l.product_id = x.id and not l.returned) as last_sold,"
                        + " (select count(*) from sale_lines l where l.product_id = x.id and l.created_at >= :start and l.created_at < :end and not l.returned) as n from ("
                        + stock + ") x where q > 0) y where n = 0 order by cost_value desc"));

        REPORTS.put("expenses-by-category", new Def(Permission.EXPENSES, "category:TEXT entries:NUMBER amount:MONEY", bar("category", "amount"), """
                select category, count(*) as entries, sum(amount) as amount from expenses
                where business_id = :bid and not voided and expense_date between :from and :to and (cast(:branch as bigint) is null or branch_id = :branch)
                group by category order by amount desc"""));
        REPORTS.put("expenses-by-month", new Def(Permission.EXPENSES, "month:MONTH entries:NUMBER amount:MONEY", bar("month", "amount"), """
                select date_trunc('month', expense_date)::date as month, count(*) as entries, sum(amount) as amount from expenses
                where business_id = :bid and not voided and expense_date between :from and :to and (cast(:branch as bigint) is null or branch_id = :branch)
                group by 1 order by 1"""));

        REPORTS.put("customer-balances", new Def(Permission.CUSTOMERS_MANAGE, "customer:TEXT phone:TEXT days0:MONEY days31:MONEY days61:MONEY days91:MONEY owed:MONEY", bar("customer", "owed"), """
                select c.name as customer, c.phone, coalesce(sum(r.open_amount) filter (where age <= 30), 0) as days0,
                       coalesce(sum(r.open_amount) filter (where age between 31 and 60), 0) as days31,
                       coalesce(sum(r.open_amount) filter (where age between 61 and 90), 0) as days61,
                       coalesce(sum(r.open_amount) filter (where age > 90), 0) as days91, sum(r.open_amount) as owed
                from (select o.*, cast(:today as date) - (o.created_at at time zone :tz)::date as age from open_receivables o where o.business_id = :bid and o.open_amount > 0) r
                join customers c on c.id = r.customer_id group by c.id order by owed desc"""));
        REPORTS.put("supplier-balances", new Def(Permission.PURCHASING, "supplier:TEXT notDue:MONEY overdue:MONEY owed:MONEY", bar("supplier", "owed"), """
                select s.name as supplier, coalesce(sum(o.open_amount) filter (where b.due_date >= :today), 0) as not_due,
                       coalesce(sum(o.open_amount) filter (where b.due_date < :today), 0) as overdue, sum(o.open_amount) as owed
                from open_bills o join supplier_bills b on b.id = o.bill_id join suppliers s on s.id = o.supplier_id
                where o.business_id = :bid and o.open_amount > 0 and (cast(:branch as bigint) is null or b.branch_id = :branch) group by s.id order by owed desc"""));

        REPORTS.put("attendance", new Def(Permission.HR, "employee:TEXT present:NUMBER late:NUMBER absent:NUMBER leave:NUMBER hours:NUMBER", NONE, """
                select e.full_name as employee, count(*) filter (where a.status = 'PRESENT') as present, count(*) filter (where a.status = 'LATE') as late,
                       count(*) filter (where a.status = 'ABSENT') as absent, count(*) filter (where a.status = 'LEAVE') as leave,
                       round(coalesce(sum(extract(epoch from a.clock_out - a.clock_in)) / 3600, 0), 1) as hours
                from employees e join attendance a on a.employee_id = e.id
                where e.business_id = :bid and a.work_date between :from and :to and (cast(:branch as bigint) is null or e.branch_id = :branch)
                group by e.id order by e.full_name"""));
        REPORTS.put("payroll", new Def(Permission.PAYROLL, "month:MONTH employees:NUMBER gross:MONEY deductions:MONEY net:MONEY", bar("month", "gross"), """
                select r.period as month, count(*) as employees, sum(p.base + p.allowances) as gross, sum(p.deductions) as deductions, sum(p.net) as net
                from payroll_runs r join payslips p on p.run_id = r.id
                where r.business_id = :bid and r.status = 'PAID' and r.period between date_trunc('month', cast(:from as date)) and :to group by r.id order by r.period"""));

        REPORTS.put("tax-on-sales", new Def(null, "taxRate:PERCENT netSales:MONEY tax:MONEY", NONE,
                "select l.tax_rate, sum(l.amount - l.tax_amount) as net_sales, sum(l.tax_amount) as tax" + LINES.formatted("") + " group by l.tax_rate order by l.tax_rate desc"));
        REPORTS.put("tax-summary", new Def(null, "month:MONTH taxCollected:MONEY taxPaid:MONEY taxDue:MONEY", bar("month", "taxCollected", "taxPaid"), """
                select date_trunc('month', e.entry_date)::date as month, coalesce(sum(l.credit - l.debit) filter (where a.system_key = 'TAX_PAYABLE'), 0) as tax_collected,
                       coalesce(sum(l.debit - l.credit) filter (where a.system_key = 'TAX_RECOVERABLE'), 0) as tax_paid,
                       sum(l.credit - l.debit) as tax_due
                from journal_entries e join journal_lines l on l.entry_id = e.id join accounts a on a.id = l.account_id
                where e.business_id = :bid and a.system_key in ('TAX_PAYABLE', 'TAX_RECOVERABLE') and e.source_type not in ('MANUAL', 'REVERSAL')
                  and e.entry_date between :from and :to and (cast(:branch as bigint) is null or e.branch_id = :branch) group by 1 order by 1"""));
        // Built from the statements in accounting.
        REPORTS.put("profit-loss", new Def(null, "section:CODE account:TEXT amount:MONEY", NONE, null));
        REPORTS.put("cash-flow", new Def(null, "section:CODE account:TEXT amount:MONEY", NONE, null));
    }

    /** Keys of the reports the current user may run. */
    public List<String> available() {
        AuthUser me = CurrentUser.get();
        return REPORTS.entrySet().stream().filter(e -> e.getValue().needs() == null || me.can(e.getValue().needs())).map(Map.Entry::getKey).toList();
    }

    public Report run(String key, LocalDate from, LocalDate to) {
        Def def = REPORTS.get(key);
        if (def == null) throw ApiException.notFound("Report");
        AuthUser me = CurrentUser.get();
        if (def.needs() != null && !me.can(def.needs())) throw ApiException.forbidden("Your role does not allow this action");
        if (from.isAfter(to)) throw ApiException.badRequest("INVALID_DATE_RANGE", "The start date must be on or before the end date");
        Business b = businesses.current();
        ZoneId zone = ZoneId.of(b.getTimezone());
        MapSqlParameterSource p = Db.p("bid", b.getId(), "branch", branches.filter(), "tz", b.getTimezone(), "from", from, "to", to,
                "today", LocalDate.now(zone), "start", java.sql.Timestamp.from(from.atStartOfDay(zone).toInstant()),
                "end", java.sql.Timestamp.from(to.plusDays(1).atStartOfDay(zone).toInstant()));
        boolean costs = me.can(Permission.COSTS_VIEW);
        List<Column> columns = Arrays.stream(def.columns().split(" ")).map(c -> c.split(":"))
                .filter(c -> costs || !Set.of("grossProfit", "margin").contains(c[0])).map(c -> new Column(c[0], Type.valueOf(c[1]))).toList();
        List<Map<String, Object>> rows = switch (key) {
            case "profit-loss" -> profitLoss(from, to);
            case "cash-flow" -> cashFlow(from, to);
            default -> db.rows(def.sql() + " limit 5000", p);
        };
        if (!costs) rows.forEach(r -> r.keySet().removeAll(Set.of("grossProfit", "margin")));
        Map<String, BigDecimal> totals = new LinkedHashMap<>();
        if (def.sql() != null) {
            for (Column c : columns) {
                boolean adds = c.type() == Type.MONEY || c.type() == Type.NUMBER;
                if (!adds || Set.of("costPrice", "sellingPrice", "averageCost", "alertLevel").contains(c.key())) continue;
                totals.put(c.key(), rows.stream().map(r -> r.get(c.key())).filter(Objects::nonNull).map(v -> new BigDecimal(v.toString()))
                        .reduce(BigDecimal.ZERO, BigDecimal::add));
            }
            BigDecimal net = totals.get("netSales"), profit = totals.get("grossProfit");
            if (net != null && profit != null && net.signum() > 0) {
                totals.put("margin", profit.multiply(BigDecimal.valueOf(100)).divide(net, 1, java.math.RoundingMode.HALF_UP));
            }
        }
        Chart chart = costs ? def.chart() : new Chart(def.chart().kind(), def.chart().label(), def.chart().values().stream().filter(v -> !v.equals("grossProfit")).toList());
        return new Report(key, from, to, columns, rows, totals, chart);
    }

    private List<Map<String, Object>> profitLoss(LocalDate from, LocalDate to) {
        StatementService.ProfitLoss pl = statements.profitLoss(from, to);
        List<Map<String, Object>> rows = new ArrayList<>();
        pl.income().forEach(l -> rows.add(line("INCOME", l.name(), l.amount())));
        rows.add(line("TOTAL_INCOME", null, pl.totalIncome()));
        pl.costOfSales().forEach(l -> rows.add(line("COST_OF_SALES", l.name(), l.amount())));
        rows.add(line("GROSS_PROFIT", null, pl.grossProfit()));
        pl.expenses().forEach(l -> rows.add(line("EXPENSE", l.name(), l.amount())));
        rows.add(line("TOTAL_EXPENSES", null, pl.totalExpenses()));
        rows.add(line("NET_PROFIT", null, pl.netProfit()));
        return rows;
    }

    private List<Map<String, Object>> cashFlow(LocalDate from, LocalDate to) {
        StatementService.CashFlow c = statements.cashFlow(from, to);
        List<Map<String, Object>> rows = new ArrayList<>();
        rows.add(line("OPENING_CASH", null, c.opening()));
        c.lines().forEach(l -> rows.add(line(l.group(), l.name(), l.amount())));
        rows.add(line("NET_CASH", null, c.net()));
        rows.add(line("CLOSING_CASH", null, c.closing()));
        return rows;
    }

    private static Map<String, Object> line(String section, String account, BigDecimal amount) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("section", section);
        if (account != null) m.put("account", account);
        m.put("amount", Money.round(amount));
        return m;
    }
}
