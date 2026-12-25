package com.bms.shift;

import com.bms.accounting.PostingService;
import com.bms.audit.AuditService;
import com.bms.branch.BranchContext;
import com.bms.common.ApiException;
import com.bms.common.Money;
import com.bms.common.PageResponse;
import com.bms.security.AuthUser;
import com.bms.security.CurrentUser;
import com.bms.security.Permission;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.dao.EmptyResultDataAccessException;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Cash drawer shifts. A user opens a shift with a float, may pay cash in or out with a reason, and closes it by
 * counting the drawer. The expected cash is worked out from that user's cash sales, cash refunds and cash debt
 * repayments made while the shift was open, so a shortage or overage shows straight away.
 */
@Service
public class ShiftService {
    private final NamedParameterJdbcTemplate jdbc;
    private final AuditService audit;
    private final BranchContext branches;
    private final PostingService postings;

    public ShiftService(NamedParameterJdbcTemplate jdbc, AuditService audit, BranchContext branches, PostingService postings) {
        this.branches = branches;
        this.postings = postings;
        this.jdbc = jdbc;
        this.audit = audit;
    }

    @Transactional(readOnly = true)
    public boolean hasOpenShift(Long userId) {
        Integer n = jdbc.queryForObject("select count(*) from cash_shifts where user_id = :uid and status = 'OPEN'",
                new MapSqlParameterSource("uid", userId), Integer.class);
        return n != null && n > 0;
    }

    @Transactional(readOnly = true)
    public ShiftDtos.Shift current() {
        Long id = openShiftId(CurrentUser.get().userId(), false);
        return id == null ? null : view(id);
    }

    @Transactional
    public ShiftDtos.Shift open(ShiftDtos.OpenRequest req) {
        AuthUser me = CurrentUser.get();
        Long id;
        try {
            id = jdbc.queryForObject("""
                    insert into cash_shifts (business_id, branch_id, user_id, status, opening_float)
                    values (:bid, :branch, :uid, 'OPEN', :float) returning id
                    """, new MapSqlParameterSource("bid", me.businessId()).addValue("uid", me.userId())
                    .addValue("branch", branches.current()).addValue("float", Money.round(req.openingFloat())), Long.class);
        } catch (DuplicateKeyException e) {
            throw ApiException.conflict("SHIFT_ALREADY_OPEN", "You already have an open shift");
        }
        audit.record("SHIFT_OPENED", "SHIFT", id, Map.of("openingFloat", Money.round(req.openingFloat())));
        return view(id);
    }

    @Transactional
    public ShiftDtos.Shift addMovement(ShiftDtos.MovementRequest req) {
        AuthUser me = CurrentUser.get();
        Long id = openShiftId(me.userId(), true);
        jdbc.update("""
                insert into shift_cash_movements (shift_id, type, amount, reason, user_id)
                values (:sid, :type, :amount, :reason, :uid)
                """, new MapSqlParameterSource("sid", id).addValue("type", req.type().name())
                .addValue("amount", Money.round(req.amount())).addValue("reason", req.reason().trim())
                .addValue("uid", me.userId()));
        Map<String, Object> d = new LinkedHashMap<>();
        d.put("type", req.type());
        d.put("amount", Money.round(req.amount()));
        d.put("reason", req.reason().trim());
        audit.record("SHIFT_CASH_" + req.type().name(), "SHIFT", id, d);
        return view(id);
    }

    @Transactional
    public ShiftDtos.Shift closeCurrent(ShiftDtos.CloseRequest req) {
        return close(openShiftId(CurrentUser.get().userId(), true), req);
    }

    /** Closes a shift. Only its own user, or an owner or manager, may close it. */
    @Transactional
    public ShiftDtos.Shift close(Long shiftId, ShiftDtos.CloseRequest req) {
        AuthUser me = CurrentUser.get();
        Map<String, Object> row;
        try {
            row = jdbc.queryForMap("""
                    select user_id, status from cash_shifts where id = :id and business_id = :bid for update
                    """, new MapSqlParameterSource("id", shiftId).addValue("bid", me.businessId()));
        } catch (EmptyResultDataAccessException e) {
            throw ApiException.notFound("Shift");
        }
        long owner = ((Number) row.get("user_id")).longValue();
        if (owner != me.userId() && !me.can(Permission.SHIFTS_MANAGE)) throw ApiException.notFound("Shift");
        if (!"OPEN".equals(row.get("status"))) throw ApiException.conflict("SHIFT_CLOSED", "This shift is already closed");

        Instant now = Instant.now();
        BigDecimal expected = view(shiftId, now).expectedCash();
        BigDecimal counted = Money.round(req.countedCash());
        BigDecimal variance = counted.subtract(expected);
        String note = req.note() == null || req.note().isBlank() ? null : req.note().trim();
        jdbc.update("""
                update cash_shifts set status = 'CLOSED', closed_at = :now, expected_cash = :expected,
                       counted_cash = :counted, variance = :variance, closing_note = :note, closed_by = :uid
                where id = :id
                """, new MapSqlParameterSource("now", Timestamp.from(now)).addValue("expected", expected)
                .addValue("counted", counted).addValue("variance", variance).addValue("note", note)
                .addValue("uid", me.userId()).addValue("id", shiftId));
        Map<String, Object> d = new LinkedHashMap<>();
        d.put("expectedCash", expected);
        d.put("countedCash", counted);
        d.put("variance", variance);
        if (note != null) d.put("note", note);
        audit.record("SHIFT_CLOSED", "SHIFT", shiftId, d);
        postings.shiftDifference(shiftId);
        return view(shiftId);
    }

    @Transactional(readOnly = true)
    public PageResponse<ShiftDtos.Shift> list(Long userId, int page, int size) {
        AuthUser me = CurrentUser.get();
        Long effectiveUser = me.can(Permission.SHIFTS_MANAGE) ? userId : me.userId();
        int safeSize = Math.min(Math.max(size, 1), 100);
        int safePage = Math.max(page, 0);
        MapSqlParameterSource p = new MapSqlParameterSource("bid", me.businessId()).addValue("uid", effectiveUser)
                .addValue("branch", branches.filter())
                .addValue("limit", safeSize).addValue("offset", safePage * safeSize);
        String where = " where business_id = :bid and (cast(:uid as bigint) is null or user_id = :uid)"
                + " and (cast(:branch as bigint) is null or branch_id = :branch) ";
        Long total = jdbc.queryForObject("select count(*) from cash_shifts" + where, p, Long.class);
        List<Long> ids = jdbc.queryForList("select id from cash_shifts" + where
                + " order by opened_at desc, id desc limit :limit offset :offset", p, Long.class);
        List<ShiftDtos.Shift> content = ids.stream().map(id -> view(id, null)).toList();
        long t = total == null ? 0 : total;
        return new PageResponse<>(content, safePage, safeSize, t, (int) ((t + safeSize - 1) / safeSize));
    }

    @Transactional(readOnly = true)
    public ShiftDtos.Shift get(Long id) {
        ShiftDtos.Shift s = view(id);
        AuthUser me = CurrentUser.get();
        if (!me.can(Permission.SHIFTS_MANAGE) && !s.userId().equals(me.userId())) throw ApiException.notFound("Shift");
        return s;
    }

    private Long openShiftId(Long userId, boolean required) {
        List<Long> ids = jdbc.queryForList("select id from cash_shifts where user_id = :uid and status = 'OPEN'",
                new MapSqlParameterSource("uid", userId), Long.class);
        if (ids.isEmpty()) {
            if (required) throw ApiException.badRequest("NO_OPEN_SHIFT", "You do not have an open shift");
            return null;
        }
        return ids.get(0);
    }

    private ShiftDtos.Shift view(Long id) {
        return view(id, null);
    }

    /** Builds the shift view; asOf overrides "now" for the end of an open shift. */
    private ShiftDtos.Shift view(Long id, Instant asOf) {
        Map<String, Object> s;
        try {
            s = jdbc.queryForMap("""
                    select c.*, u.full_name as user_name, cb.full_name as closed_by_name
                    from cash_shifts c join users u on u.id = c.user_id
                    left join users cb on cb.id = c.closed_by
                    where c.id = :id and c.business_id = :bid
                    """, new MapSqlParameterSource("id", id).addValue("bid", CurrentUser.businessId()));
        } catch (EmptyResultDataAccessException e) {
            throw ApiException.notFound("Shift");
        }
        Instant from = ((Timestamp) s.get("opened_at")).toInstant();
        Instant to = s.get("closed_at") != null ? ((Timestamp) s.get("closed_at")).toInstant()
                : asOf != null ? asOf : Instant.now();
        long uid = ((Number) s.get("user_id")).longValue();
        long bid = ((Number) s.get("business_id")).longValue();
        MapSqlParameterSource p = new MapSqlParameterSource("bid", bid).addValue("uid", uid)
                .addValue("from", Timestamp.from(from)).addValue("to", Timestamp.from(to)).addValue("sid", id);

        Map<String, Object> sales = jdbc.queryForMap("""
                select count(distinct s.id) as cnt,
                  coalesce(sum(case when p.method = 'CASH' then p.amount end), 0) as cash,
                  coalesce(sum(case when p.method = 'CARD' then p.amount end), 0) as card,
                  coalesce(sum(case when p.method = 'MOBILE_MONEY' then p.amount end), 0) as mobile,
                  coalesce(sum(case when p.method = 'BANK' then p.amount end), 0) as bank,
                  coalesce(sum(case when p.method = 'CREDIT' then p.amount end), 0) as credit
                from sales s join sale_payments p on p.sale_id = s.id
                where s.business_id = :bid and s.cashier_id = :uid and s.created_at >= :from and s.created_at <= :to
                """, p);
        BigDecimal cashRefunds = dec(jdbc.queryForObject("""
                select coalesce(sum(total), 0) from refunds
                where business_id = :bid and user_id = :uid and method = 'CASH' and created_at >= :from and created_at <= :to
                """, p, BigDecimal.class));
        BigDecimal repayments = dec(jdbc.queryForObject("""
                select coalesce(-sum(amount), 0) from customer_ledger
                where business_id = :bid and user_id = :uid and type = 'PAYMENT' and method = 'CASH'
                  and created_at >= :from and created_at <= :to
                """, p, BigDecimal.class));
        List<ShiftDtos.Movement> movements = jdbc.query("""
                select m.*, u.full_name from shift_cash_movements m join users u on u.id = m.user_id
                where m.shift_id = :sid order by m.created_at, m.id
                """, p, (rs, i) -> movement(rs));
        BigDecimal payIns = movements.stream().filter(m -> m.type() == ShiftDtos.MovementType.PAY_IN)
                .map(ShiftDtos.Movement::amount).reduce(Money.zero(), BigDecimal::add);
        BigDecimal payOuts = movements.stream().filter(m -> m.type() == ShiftDtos.MovementType.PAY_OUT)
                .map(ShiftDtos.Movement::amount).reduce(Money.zero(), BigDecimal::add);
        ShiftDtos.Takings takings = new ShiftDtos.Takings(((Number) sales.get("cnt")).longValue(),
                dec(sales.get("cash")), dec(sales.get("card")), dec(sales.get("mobile")), dec(sales.get("bank")), dec(sales.get("credit")),
                cashRefunds, repayments, payIns, payOuts);

        BigDecimal opening = dec(s.get("opening_float"));
        boolean open = "OPEN".equals(s.get("status"));
        BigDecimal expected = open
                ? opening.add(takings.cashSales()).subtract(cashRefunds).add(repayments).add(payIns).subtract(payOuts)
                : dec(s.get("expected_cash"));
        return new ShiftDtos.Shift(id, uid, (String) s.get("user_name"), (String) s.get("status"), opening, from,
                open ? null : to, expected, open ? null : dec(s.get("counted_cash")),
                open ? null : dec(s.get("variance")), (String) s.get("closing_note"), (String) s.get("closed_by_name"),
                takings, movements);
    }

    private static ShiftDtos.Movement movement(ResultSet rs) throws SQLException {
        return new ShiftDtos.Movement(rs.getLong("id"), ShiftDtos.MovementType.valueOf(rs.getString("type")),
                rs.getBigDecimal("amount"), rs.getString("reason"), rs.getString("full_name"),
                rs.getTimestamp("created_at").toInstant());
    }

    private static BigDecimal dec(Object o) {
        return o == null ? Money.zero() : Money.round(new BigDecimal(o.toString()));
    }
}
