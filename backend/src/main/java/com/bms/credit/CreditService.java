package com.bms.credit;

import com.bms.accounting.PostingService;
import com.bms.audit.AuditService;
import com.bms.branch.BranchContext;
import com.bms.business.Business;
import com.bms.business.BusinessService;
import com.bms.common.ApiException;
import com.bms.common.Money;
import com.bms.sale.PaymentMethod;
import com.bms.security.AuthUser;
import com.bms.security.CurrentUser;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.*;

/**
 * Customer accounts ("deni"): credit sales add to what a customer owes, repayments and refunds to the account
 * reduce it. The balance on the customer row only ever changes together with an append-only ledger row, under a
 * row lock, so the two always agree.
 */
@Service
public class CreditService {
    private final NamedParameterJdbcTemplate jdbc;
    private final BusinessService businesses;
    private final AuditService audit;
    private final BranchContext branches;
    private final PostingService postings;

    public CreditService(NamedParameterJdbcTemplate jdbc, BusinessService businesses, AuditService audit,
                         BranchContext branches, PostingService postings) {
        this.branches = branches;
        this.postings = postings;
        this.jdbc = jdbc;
        this.businesses = businesses;
        this.audit = audit;
    }

    private record Account(Long id, String name, BigDecimal balance, BigDecimal creditLimit) {}

    private Account lock(Long customerId) {
        List<Account> rows = jdbc.query("""
                select id, name, balance, credit_limit from customers
                where id = :id and business_id = :bid for update
                """, new MapSqlParameterSource("id", customerId).addValue("bid", CurrentUser.businessId()),
                (rs, i) -> new Account(rs.getLong("id"), rs.getString("name"), rs.getBigDecimal("balance"),
                        rs.getBigDecimal("credit_limit")));
        if (rows.isEmpty()) throw ApiException.notFound("Customer");
        return rows.get(0);
    }

    private BigDecimal post(Account acc, CreditDtos.LedgerType type, BigDecimal amount, PaymentMethod method,
                            String reference, String note, Long saleId, Long refundId) {
        AuthUser me = CurrentUser.get();
        BigDecimal after = Money.round(acc.balance().add(amount));
        jdbc.update("update customers set balance = :after, updated_at = now() where id = :id",
                new MapSqlParameterSource("after", after).addValue("id", acc.id()));
        jdbc.update("""
                insert into customer_ledger (business_id, customer_id, type, amount, balance_after, method, reference,
                                             note, sale_id, refund_id, user_id)
                values (:bid, :cid, :type, :amount, :after, :method, :reference, :note, :saleId, :refundId, :uid)
                """, new MapSqlParameterSource()
                .addValue("bid", me.businessId()).addValue("cid", acc.id()).addValue("type", type.name())
                .addValue("amount", amount).addValue("after", after)
                .addValue("method", method == null ? null : method.name())
                .addValue("reference", reference).addValue("note", note)
                .addValue("saleId", saleId).addValue("refundId", refundId).addValue("uid", me.userId()));
        return after;
    }

    /** Puts part or all of a sale on the customer's account, within the customer's credit limit. */
    @Transactional(propagation = Propagation.MANDATORY)
    public void recordCreditSale(Long customerId, Long saleId, String receiptNumber, BigDecimal amount, boolean invoice) {
        Account acc = lock(customerId);
        // An invoice may go to a customer without a limit, but never above a limit that was set.
        if (acc.creditLimit() == null && invoice) {
            post(acc, CreditDtos.LedgerType.CREDIT_SALE, amount, null, receiptNumber, null, saleId, null);
            return;
        }
        if (acc.creditLimit() == null) {
            throw ApiException.badRequest("CREDIT_NOT_ALLOWED", acc.name()
                    + " is not set up to buy on credit. An owner or manager can set a credit limit on the customer.")
                    .withArgs(acc.name());
        }
        BigDecimal after = acc.balance().add(amount);
        if (after.compareTo(acc.creditLimit()) > 0) {
            BigDecimal available = acc.creditLimit().subtract(acc.balance()).max(Money.zero());
            throw ApiException.badRequest("CREDIT_LIMIT_EXCEEDED", acc.name() + " can take at most " + available
                    + " more on credit (limit " + acc.creditLimit() + ", owes " + acc.balance() + ")")
                    .withArgs(acc.name(), available.toPlainString(), acc.creditLimit().toPlainString(), acc.balance().toPlainString());
        }
        post(acc, CreditDtos.LedgerType.CREDIT_SALE, amount, null, receiptNumber, null, saleId, null);
    }

    /** A refund paid back to the customer's account reduces what they owe. */
    @Transactional(propagation = Propagation.MANDATORY)
    public void recordRefund(Long customerId, Long saleId, Long refundId, String refundNumber, BigDecimal amount) {
        if (amount.signum() == 0) return;
        Account acc = lock(customerId);
        post(acc, CreditDtos.LedgerType.REFUND, amount.negate(), null, refundNumber, null, saleId, refundId);
    }

    @Transactional
    public CreditDtos.LedgerEntry receivePayment(Long customerId, CreditDtos.ReceivePaymentRequest req) {
        if (req.method() == PaymentMethod.CREDIT) {
            throw ApiException.badRequest("INVALID_METHOD", "A repayment must be cash, card or mobile money");
        }
        Account acc = lock(customerId);
        BigDecimal amount = Money.round(req.amount());
        if (acc.balance().signum() <= 0) {
            throw ApiException.badRequest("NOTHING_OWED", acc.name() + " does not owe anything").withArgs(acc.name());
        }
        if (amount.compareTo(acc.balance()) > 0) {
            throw ApiException.badRequest("OVERPAYMENT", acc.name() + " owes only " + acc.balance())
                    .withKey("error.OVERPAYMENT_DEBT").withArgs(acc.name(), acc.balance().toPlainString());
        }
        String reference = blank(req.reference());
        String note = blank(req.note());
        BigDecimal after = post(acc, CreditDtos.LedgerType.PAYMENT, amount.negate(), req.method(), reference, note,
                null, null);
        Map<String, Object> d = new LinkedHashMap<>();
        d.put("customer", acc.name());
        d.put("amount", amount);
        d.put("method", req.method());
        d.put("balanceAfter", after);
        audit.record("CREDIT_PAYMENT_RECEIVED", "CUSTOMER", acc.id(), d);
        CreditDtos.LedgerEntry entry = entries(customerId, 1).get(0);
        postings.customerPayment(entry.id(), branches.current());
        return entry;
    }

    /** What a customer already owed when the business started using the system. Allowed once, before anything else. */
    @Transactional
    public CreditDtos.LedgerEntry openingBalance(Long customerId, BigDecimal amount) {
        Account acc = lock(customerId);
        if (!entries(customerId, 1).isEmpty()) {
            throw ApiException.conflict("HAS_HISTORY", "An opening balance can only be entered before the first transaction");
        }
        BigDecimal value = Money.round(amount);
        post(acc, CreditDtos.LedgerType.OPENING, value, null, null, null, null, null);
        CreditDtos.LedgerEntry entry = entries(customerId, 1).get(0);
        postings.customerOpening(entry.id(), branches.current());
        audit.record("OPENING_BALANCE", "CUSTOMER", acc.id(), Map.of("customer", acc.name(), "amount", value));
        return entry;
    }

    @Transactional(readOnly = true)
    public CreditDtos.Statement statement(Long customerId) {
        Map<String, Object> c;
        try {
            c = jdbc.queryForMap("select id, name, phone, balance, credit_limit from customers where id = :id and business_id = :bid",
                    new MapSqlParameterSource("id", customerId).addValue("bid", CurrentUser.businessId()));
        } catch (org.springframework.dao.EmptyResultDataAccessException e) {
            throw ApiException.notFound("Customer");
        }
        return new CreditDtos.Statement(customerId, (String) c.get("name"), (String) c.get("phone"),
                (BigDecimal) c.get("credit_limit"), (BigDecimal) c.get("balance"), entries(customerId, 500));
    }

    private List<CreditDtos.LedgerEntry> entries(Long customerId, int limit) {
        return jdbc.query("""
                select l.*, s.receipt_number, u.full_name
                from customer_ledger l
                left join sales s on s.id = l.sale_id
                join users u on u.id = l.user_id
                where l.business_id = :bid and l.customer_id = :cid
                order by l.created_at desc, l.id desc
                limit :limit
                """, new MapSqlParameterSource("bid", CurrentUser.businessId()).addValue("cid", customerId)
                .addValue("limit", limit), (rs, i) -> new CreditDtos.LedgerEntry(rs.getLong("id"),
                CreditDtos.LedgerType.valueOf(rs.getString("type")), rs.getBigDecimal("amount"),
                rs.getBigDecimal("balance_after"),
                rs.getString("method") == null ? null : PaymentMethod.valueOf(rs.getString("method")),
                rs.getString("reference"), rs.getString("note"), (Long) rs.getObject("sale_id", Long.class),
                rs.getString("receipt_number"), (Long) rs.getObject("refund_id", Long.class),
                rs.getString("full_name"), rs.getTimestamp("created_at").toInstant()));
    }

    /**
     * Everyone who owes money, with aging. Payments and refunds are applied to the oldest credit sales first, so
     * what remains unpaid is dated by the sales it came from.
     */
    @Transactional(readOnly = true)
    public CreditDtos.DebtorsReport debtors() {
        Business b = businesses.current();
        ZoneId zone = ZoneId.of(b.getTimezone());
        LocalDate today = LocalDate.now(zone);
        MapSqlParameterSource p = new MapSqlParameterSource("bid", b.getId());

        record Row(long customerId, BigDecimal amount, Instant at, String type) {}
        Map<Long, List<Row>> ledger = new HashMap<>();
        jdbc.query("""
                select l.customer_id, l.amount, l.created_at, l.type from customer_ledger l
                join customers c on c.id = l.customer_id
                where l.business_id = :bid and c.balance > 0
                order by l.customer_id, l.created_at, l.id
                """, p, rs -> {
            ledger.computeIfAbsent(rs.getLong("customer_id"), k -> new ArrayList<>()).add(new Row(
                    rs.getLong("customer_id"), rs.getBigDecimal("amount"), rs.getTimestamp("created_at").toInstant(),
                    rs.getString("type")));
        });

        List<CreditDtos.Debtor> debtors = new ArrayList<>();
        BigDecimal[] totals = {Money.zero(), Money.zero(), Money.zero(), Money.zero(), Money.zero()};
        jdbc.query("""
                select id, name, phone, balance, credit_limit from customers
                where business_id = :bid and balance > 0 order by balance desc, name
                """, p, rs -> {
            long id = rs.getLong("id");
            List<Row> rows = ledger.getOrDefault(id, List.of());
            // FIFO: debits queue up, credits eat the oldest debits first.
            Deque<BigDecimal[]> open = new ArrayDeque<>(); // [remaining, epochSecond]
            Instant lastPayment = null;
            BigDecimal unapplied = Money.zero(); // money paid in advance, used against later credit sales
            for (Row r : rows) {
                if (r.type().equals("PAYMENT")) lastPayment = r.at();
                if (r.amount().signum() > 0) {
                    BigDecimal owed = r.amount().subtract(unapplied.min(r.amount()));
                    unapplied = unapplied.subtract(r.amount().subtract(owed));
                    if (owed.signum() > 0) {
                        open.addLast(new BigDecimal[]{owed, BigDecimal.valueOf(r.at().getEpochSecond())});
                    }
                } else {
                    BigDecimal left = r.amount().negate();
                    while (left.signum() > 0 && !open.isEmpty()) {
                        BigDecimal[] first = open.peekFirst();
                        BigDecimal take = first[0].min(left);
                        first[0] = first[0].subtract(take);
                        left = left.subtract(take);
                        if (first[0].signum() == 0) open.removeFirst();
                    }
                    unapplied = unapplied.add(left);
                }
            }
            BigDecimal[] buckets = {Money.zero(), Money.zero(), Money.zero(), Money.zero()};
            LocalDate oldest = null;
            for (BigDecimal[] o : open) {
                LocalDate day = Instant.ofEpochSecond(o[1].longValue()).atZone(zone).toLocalDate();
                if (oldest == null) oldest = day;
                long age = ChronoUnit.DAYS.between(day, today);
                int bucket = age <= 30 ? 0 : age <= 60 ? 1 : age <= 90 ? 2 : 3;
                buckets[bucket] = buckets[bucket].add(o[0]);
            }
            BigDecimal balance = rs.getBigDecimal("balance");
            debtors.add(new CreditDtos.Debtor(id, rs.getString("name"), rs.getString("phone"),
                    rs.getBigDecimal("credit_limit"), balance, buckets[0], buckets[1], buckets[2], buckets[3], oldest,
                    lastPayment));
            totals[0] = totals[0].add(balance);
            for (int i = 0; i < 4; i++) totals[i + 1] = totals[i + 1].add(buckets[i]);
        });
        return new CreditDtos.DebtorsReport(b.getCurrency(), totals[0], totals[1], totals[2], totals[3], totals[4],
                debtors);
    }

    private static String blank(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }
}
