package com.bms.expense;

import com.bms.accounting.PostingService;
import com.bms.audit.AuditService;
import com.bms.branch.BranchContext;
import com.bms.common.ApiException;
import com.bms.common.Money;
import com.bms.security.AuthUser;
import com.bms.security.CurrentUser;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.sql.Date;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.util.*;

/** Business expenses. They are never deleted: a wrong entry is voided with a reason and kept for the record. */
@Service
public class ExpenseService {
    private static final String SELECT = """
            select e.*, u.full_name as user_name, v.full_name as voided_by_name
            from expenses e join users u on u.id = e.user_id left join users v on v.id = e.voided_by
            """;
    private final NamedParameterJdbcTemplate jdbc;
    private final AuditService audit;
    private final BranchContext branches;
    private final PostingService postings;

    public ExpenseService(NamedParameterJdbcTemplate jdbc, AuditService audit, BranchContext branches, PostingService postings) {
        this.branches = branches;
        this.postings = postings;
        this.jdbc = jdbc;
        this.audit = audit;
    }

    @Transactional
    public ExpenseDtos.Expense create(ExpenseDtos.ExpenseRequest req) {
        AuthUser me = CurrentUser.get();
        if (req.expenseDate().isAfter(LocalDate.now().plusDays(1))) {
            throw ApiException.badRequest("FUTURE_DATE", "The expense date cannot be in the future");
        }
        Long id = jdbc.queryForObject("""
                insert into expenses (business_id, expense_date, category, description, amount, method, reference,
                                      paid_to, user_id, branch_id)
                values (:bid, :date, :category, :description, :amount, :method, :reference, :paidTo, :uid, :branch)
                returning id
                """, new MapSqlParameterSource("bid", me.businessId()).addValue("date", Date.valueOf(req.expenseDate()))
                .addValue("category", req.category().trim()).addValue("description", blank(req.description()))
                .addValue("amount", Money.round(req.amount())).addValue("method", req.method().name())
                .addValue("reference", blank(req.reference())).addValue("paidTo", blank(req.paidTo()))
                .addValue("uid", me.userId()).addValue("branch", branches.current()), Long.class);
        postings.expense(id);
        Map<String, Object> d = new LinkedHashMap<>();
        d.put("date", req.expenseDate());
        d.put("category", req.category().trim());
        d.put("amount", Money.round(req.amount()));
        d.put("method", req.method());
        audit.record("EXPENSE_RECORDED", "EXPENSE", id, d);
        return get(id);
    }

    @Transactional
    public ExpenseDtos.Expense voidExpense(Long id, ExpenseDtos.VoidRequest req) {
        AuthUser me = CurrentUser.get();
        int n = jdbc.update("""
                update expenses set voided = true, void_reason = :reason, voided_by = :uid, voided_at = now()
                where id = :id and business_id = :bid and not voided
                  and (cast(:branch as bigint) is null or branch_id = :branch)
                """, new MapSqlParameterSource("reason", req.reason().trim()).addValue("branch", me.branchId()).addValue("uid", me.userId())
                .addValue("id", id).addValue("bid", me.businessId()));
        ExpenseDtos.Expense e = get(id);
        if (n == 0) throw ApiException.conflict("ALREADY_VOIDED", "This expense is already voided");
        postings.expenseVoid(id);
        audit.record("EXPENSE_VOIDED", "EXPENSE", id, Map.of("amount", e.amount(), "reason", req.reason().trim()));
        return e;
    }

    @Transactional(readOnly = true)
    public ExpenseDtos.Expense get(Long id) {
        List<ExpenseDtos.Expense> list = jdbc.query(SELECT + " where e.id = :id and e.business_id = :bid"
                + " and (cast(:branch as bigint) is null or e.branch_id = :branch)",
                new MapSqlParameterSource("id", id).addValue("bid", CurrentUser.businessId())
                        .addValue("branch", CurrentUser.get().branchId()), (rs, i) -> map(rs));
        if (list.isEmpty()) throw ApiException.notFound("Expense");
        return list.get(0);
    }

    @Transactional(readOnly = true)
    public ExpenseDtos.ExpenseList search(LocalDate from, LocalDate to, String category, boolean includeVoided,
                                          int page, int size) {
        if (from != null && to != null && from.isAfter(to)) {
            throw ApiException.badRequest("INVALID_DATE_RANGE", "The start date must be on or before the end date");
        }
        int safeSize = Math.min(Math.max(size, 1), 200);
        int safePage = Math.max(page, 0);
        MapSqlParameterSource p = new MapSqlParameterSource("bid", CurrentUser.businessId())
                .addValue("from", from == null ? null : Date.valueOf(from))
                .addValue("to", to == null ? null : Date.valueOf(to))
                .addValue("category", category == null || category.isBlank() ? null : category.trim())
                .addValue("includeVoided", includeVoided).addValue("branch", branches.filter())
                .addValue("limit", safeSize).addValue("offset", safePage * safeSize);
        String where = """
                 where e.business_id = :bid
                   and (cast(:branch as bigint) is null or e.branch_id = :branch)
                   and (cast(:from as date) is null or e.expense_date >= :from)
                   and (cast(:to as date) is null or e.expense_date <= :to)
                   and (cast(:category as varchar) is null or e.category = :category)
                """;
        String filter = where + " and (:includeVoided or not e.voided) ";
        Long count = jdbc.queryForObject("select count(*) from expenses e" + filter, p, Long.class);
        List<ExpenseDtos.Expense> rows = jdbc.query(SELECT + filter
                + " order by e.expense_date desc, e.id desc limit :limit offset :offset", p, (rs, i) -> map(rs));
        // Totals always leave voided expenses out.
        List<ExpenseDtos.CategoryTotal> byCategory = jdbc.query("select e.category, count(*) as cnt, sum(e.amount) as amount from expenses e"
                + where + " and not e.voided group by e.category order by sum(e.amount) desc", p,
                (rs, i) -> new ExpenseDtos.CategoryTotal(rs.getString("category"), rs.getLong("cnt"),
                        Money.round(rs.getBigDecimal("amount"))));
        BigDecimal total = byCategory.stream().map(ExpenseDtos.CategoryTotal::amount).reduce(Money.zero(), BigDecimal::add);
        long c = count == null ? 0 : count;
        return new ExpenseDtos.ExpenseList(rows, safePage, safeSize, c, (int) ((c + safeSize - 1) / safeSize), total,
                byCategory);
    }

    @Transactional(readOnly = true)
    public List<String> categories() {
        List<String> used = jdbc.queryForList(
                "select distinct category from expenses where business_id = :bid order by category",
                new MapSqlParameterSource("bid", CurrentUser.businessId()), String.class);
        TreeSet<String> all = new TreeSet<>(String.CASE_INSENSITIVE_ORDER);
        all.addAll(ExpenseDtos.DEFAULT_CATEGORIES);
        all.addAll(used);
        return new ArrayList<>(all);
    }

    private static ExpenseDtos.Expense map(ResultSet rs) throws SQLException {
        return new ExpenseDtos.Expense(rs.getLong("id"), rs.getDate("expense_date").toLocalDate(),
                rs.getString("category"), rs.getString("description"), rs.getBigDecimal("amount"),
                ExpenseDtos.Method.valueOf(rs.getString("method")), rs.getString("reference"), rs.getString("paid_to"),
                rs.getString("user_name"), rs.getBoolean("voided"), rs.getString("void_reason"),
                rs.getString("voided_by_name"),
                rs.getTimestamp("voided_at") == null ? null : rs.getTimestamp("voided_at").toInstant(),
                rs.getTimestamp("created_at").toInstant());
    }

    private static String blank(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }
}
