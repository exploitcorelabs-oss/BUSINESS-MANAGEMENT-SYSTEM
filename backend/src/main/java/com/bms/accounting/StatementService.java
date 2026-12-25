package com.bms.accounting;

import com.bms.branch.BranchContext;
import com.bms.common.ApiException;
import com.bms.common.Db;
import com.bms.common.Money;
import com.bms.security.CurrentUser;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;

/** Financial statements, all worked out from the journal. */
@Service
@Transactional(readOnly = true)
public class StatementService {
    private static final String BRANCH = " and (cast(:branch as bigint) is null or e.branch_id = :branch) ";

    private final Db db;
    private final BranchContext branches;

    public StatementService(Db db, BranchContext branches) {
        this.db = db;
        this.branches = branches;
    }

    public record Line(Long accountId, String code, String name, String systemKey, BigDecimal amount) {}
    public record ProfitLoss(List<Line> income, BigDecimal totalIncome, List<Line> costOfSales, BigDecimal totalCostOfSales,
                             BigDecimal grossProfit, List<Line> expenses, BigDecimal totalExpenses, BigDecimal netProfit) {}
    public record BalanceSheet(LocalDate asOf, List<Line> assets, BigDecimal totalAssets, List<Line> liabilities,
                               BigDecimal totalLiabilities, List<Line> equity, BigDecimal profitToDate, BigDecimal totalEquity,
                               boolean balanced) {}
    /** group is one of CUSTOMERS, SUPPLIERS, EXPENSES, OTHER_OPERATING, INVESTING, FINANCING, OPENING. */
    public record CashLine(String group, String name, BigDecimal amount) {}
    public record CashFlow(BigDecimal opening, List<CashLine> lines, BigDecimal moneyIn, BigDecimal moneyOut, BigDecimal net,
                           BigDecimal closing) {}
    public record TrialRow(Long accountId, String code, String name, String type, String systemKey, BigDecimal debit, BigDecimal credit) {}

    private MapSqlParameterSource params(LocalDate from, LocalDate to) {
        if (from != null && to != null && from.isAfter(to)) {
            throw ApiException.badRequest("INVALID_DATE_RANGE", "The start date must be on or before the end date");
        }
        return Db.p("bid", CurrentUser.businessId(), "branch", branches.filter(),
                "from", from == null ? LocalDate.of(1970, 1, 1) : from, "to", to == null ? LocalDate.of(9999, 1, 1) : to);
    }

    /** Balance per account in its natural direction: assets and expenses by debit, the rest by credit. */
    private List<Line> totals(String types, MapSqlParameterSource p) {
        return db.rows("""
                select a.id, a.code, a.name, a.system_key,
                       sum(case when a.type in ('ASSET', 'EXPENSE') then l.debit - l.credit else l.credit - l.debit end) as amount
                from journal_lines l join journal_entries e on e.id = l.entry_id join accounts a on a.id = l.account_id
                where e.business_id = :bid and e.entry_date between :from and :to and a.type in (""" + types + ")" + BRANCH + """
                group by a.id having sum(l.debit - l.credit) <> 0 order by a.code
                """, p).stream().map(r -> new Line(Db.id(r, "id"), (String) r.get("code"), (String) r.get("name"),
                (String) r.get("systemKey"), Db.dec(r, "amount"))).toList();
    }

    private static BigDecimal sum(List<Line> lines) {
        return lines.stream().map(Line::amount).reduce(Money.zero(), BigDecimal::add);
    }

    public ProfitLoss profitLoss(LocalDate from, LocalDate to) {
        MapSqlParameterSource p = params(from, to);
        List<Line> income = totals("'INCOME'", p);
        // Accounts 5000 to 5999 belong to the goods themselves; the rest are running costs.
        List<Line> all = totals("'EXPENSE'", p);
        List<Line> cost = all.stream().filter(l -> l.code().startsWith("5")).toList();
        List<Line> expenses = all.stream().filter(l -> !l.code().startsWith("5")).toList();
        BigDecimal gross = sum(income).subtract(sum(cost));
        return new ProfitLoss(income, sum(income), cost, sum(cost), gross, expenses, sum(expenses), gross.subtract(sum(expenses)));
    }

    public BalanceSheet balanceSheet(LocalDate asOf) {
        MapSqlParameterSource p = params(null, asOf);
        List<Line> assets = totals("'ASSET'", p), liabilities = totals("'LIABILITY'", p), equity = totals("'EQUITY'", p);
        BigDecimal profit = sum(totals("'INCOME'", p)).subtract(sum(totals("'EXPENSE'", p)));
        BigDecimal totalEquity = sum(equity).add(profit);
        return new BalanceSheet(asOf, assets, sum(assets), liabilities, sum(liabilities), equity, profit, totalEquity,
                sum(assets).compareTo(sum(liabilities).add(totalEquity)) == 0);
    }

    /**
     * Direct method. In a balanced entry the money lines equal the opposite of all other lines, so grouping the
     * other lines of every entry that moved money explains the change in money exactly.
     */
    public CashFlow cashFlow(LocalDate from, LocalDate to) {
        MapSqlParameterSource p = params(from, to);
        BigDecimal opening = db.money("""
                select sum(l.debit - l.credit) from journal_lines l join journal_entries e on e.id = l.entry_id
                join accounts a on a.id = l.account_id
                where e.business_id = :bid and a.is_money and e.entry_date < :from
                """ + BRANCH, p);
        Map<String, BigDecimal> grouped = new LinkedHashMap<>();
        for (Map<String, Object> r : db.rows("""
                select a.name, a.type, a.system_key, sum(l.credit - l.debit) as amount
                from journal_lines l join journal_entries e on e.id = l.entry_id join accounts a on a.id = l.account_id
                where e.business_id = :bid and e.entry_date between :from and :to and not a.is_money
                  and not (e.source_type in ('SALE', 'REFUND') and a.system_key in ('INVENTORY', 'COST_OF_SALES'))
                  and exists (select 1 from journal_lines m join accounts ma on ma.id = m.account_id
                              where m.entry_id = e.id and ma.is_money)
                """ + BRANCH + " group by a.id order by a.code", p)) {
            String key = (String) r.get("systemKey"), type = (String) r.get("type"), name = (String) r.get("name");
            String line = switch (key == null ? "" : key) {
                case "SALES", "DISCOUNTS", "RETURNS", "TAX_PAYABLE", "RECEIVABLE" -> "CUSTOMERS|Received from customers";
                case "PAYABLE", "GOODS_NOT_BILLED", "INVENTORY" -> "SUPPLIERS|Paid to suppliers";
                case "OPENING_EQUITY" -> "OPENING|" + name;
                default -> switch (type) {
                    case "EXPENSE" -> "EXPENSES|" + name;
                    case "INCOME" -> "OTHER_OPERATING|" + name;
                    case "ASSET" -> (key == null ? "INVESTING|" : "OTHER_OPERATING|") + name;
                    case "LIABILITY" -> (key == null ? "FINANCING|" : "OTHER_OPERATING|") + name;
                    default -> "FINANCING|" + name;
                };
            };
            grouped.merge(line, Db.dec(r, "amount"), BigDecimal::add);
        }
        List<CashLine> lines = grouped.entrySet().stream().filter(e -> e.getValue().signum() != 0).map(e -> {
            String[] parts = e.getKey().split("\\|", 2);
            return new CashLine(parts[0], parts[1], e.getValue());
        }).toList();
        BigDecimal net = lines.stream().map(CashLine::amount).reduce(Money.zero(), BigDecimal::add);
        // Transfers between the business's own accounts are neither money in nor money out.
        BigDecimal in = db.money(moneyMovement("greatest(moved, 0)"), p), out = db.money(moneyMovement("greatest(-moved, 0)"), p);
        return new CashFlow(opening, lines, in, out, net, opening.add(net));
    }

    private static String moneyMovement(String expression) {
        return "select sum(" + expression + ") from (select sum(l.debit - l.credit) as moved from journal_lines l "
                + "join journal_entries e on e.id = l.entry_id join accounts a on a.id = l.account_id "
                + "where e.business_id = :bid and a.is_money and e.entry_date between :from and :to" + BRANCH + "group by e.id) x";
    }

    public List<TrialRow> trialBalance(LocalDate asOf) {
        return db.rows("""
                select a.id, a.code, a.name, a.type, a.system_key, sum(l.debit - l.credit) as net
                from journal_lines l join journal_entries e on e.id = l.entry_id join accounts a on a.id = l.account_id
                where e.business_id = :bid and e.entry_date between :from and :to
                """ + BRANCH + " group by a.id having sum(l.debit - l.credit) <> 0 order by a.code", params(null, asOf)).stream().map(r -> {
            BigDecimal net = Db.dec(r, "net");
            return new TrialRow(Db.id(r, "id"), (String) r.get("code"), (String) r.get("name"), (String) r.get("type"),
                    (String) r.get("systemKey"), net.max(Money.zero()), net.negate().max(Money.zero()));
        }).toList();
    }
}
