package com.bms.accounting;

import com.bms.accounting.LedgerService.Lines;
import com.bms.audit.AuditService;
import com.bms.branch.BranchContext;
import com.bms.common.ApiException;
import com.bms.common.Db;
import com.bms.common.Money;
import com.bms.common.PageResponse;
import com.bms.security.AuthUser;
import com.bms.security.CurrentUser;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;

/** Chart of accounts, journal, bank reconciliation and financial statements. */
@RestController
@RequestMapping("/api/accounting")
@PreAuthorize("hasAuthority('ACCOUNTING')")
public class AccountingController {
    private final Db db;
    private final LedgerService ledger;
    private final StatementService statements;
    private final BranchContext branches;
    private final AuditService audit;

    public AccountingController(Db db, LedgerService ledger, StatementService statements, BranchContext branches, AuditService audit) {
        this.db = db;
        this.ledger = ledger;
        this.statements = statements;
        this.branches = branches;
        this.audit = audit;
    }

    public record AccountRequest(@NotBlank @Size(max = 12) @Pattern(regexp = "[0-9]{3,6}", message = "must be 3 to 6 digits") String code,
                                 @NotBlank @Size(max = 120) String name,
                                 @NotNull @Pattern(regexp = "ASSET|LIABILITY|EQUITY|INCOME|EXPENSE") String type,
                                 boolean money, Boolean active) {}
    public record LineRequest(@NotNull Long accountId,
                              @DecimalMin("0.00") @Digits(integer = 12, fraction = 2) BigDecimal debit,
                              @DecimalMin("0.00") @Digits(integer = 12, fraction = 2) BigDecimal credit) {}
    /** kind only labels the entry: a journal entry, a transfer, other income or an opening balance. */
    public record EntryRequest(@NotNull LocalDate date, @NotBlank @Size(max = 500) String memo,
                               @Pattern(regexp = "MANUAL|TRANSFER|INCOME|OPENING") String kind,
                               @NotNull @Size(min = 2, max = 50) List<@Valid @NotNull LineRequest> lines) {}
    public record ReconcileRequest(@NotNull LocalDate statementDate,
                                   @NotNull @Digits(integer = 12, fraction = 2) BigDecimal statementBalance,
                                   @NotEmpty @Size(max = 2000) List<@NotNull Long> lineIds) {}

    // ---------------------------------------------------------------- Accounts

    @GetMapping("/accounts")
    @Transactional(readOnly = true)
    public List<Map<String, Object>> accounts() {
        return db.rows("""
                select a.id, a.code, a.name, a.type, a.system_key, a.is_money, a.active,
                       coalesce(sum(case when a.type in ('ASSET', 'EXPENSE') then l.debit - l.credit else l.credit - l.debit end), 0) as balance
                from accounts a
                left join (select l.* from journal_lines l join journal_entries e on e.id = l.entry_id
                           where e.business_id = :bid and (cast(:branch as bigint) is null or e.branch_id = :branch)) l on l.account_id = a.id
                where a.business_id = :bid group by a.id order by a.code
                """, Db.p("bid", CurrentUser.businessId(), "branch", branches.filter()));
    }

    /** Accounts money can be paid from, for forms outside accounting. Balances are left out. */
    @GetMapping("/money-accounts")
    @PreAuthorize("hasAnyAuthority('ACCOUNTING', 'SUPPLIER_PAYMENTS', 'PAYROLL')")
    @Transactional(readOnly = true)
    public List<Map<String, Object>> moneyAccounts() {
        return db.rows("select id, code, name, system_key from accounts where business_id = :bid and is_money and active order by code",
                Db.p("bid", CurrentUser.businessId()));
    }

    @PostMapping("/accounts")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public Map<String, Object> createAccount(@Valid @RequestBody AccountRequest req) {
        if (req.money() && !req.type().equals("ASSET")) {
            throw ApiException.badRequest("MONEY_NOT_ASSET", "Only an asset account can hold money");
        }
        codeFree(req.code(), 0L);
        long id = db.insert("insert into accounts (business_id, code, name, type, is_money) values (:bid, :code, :name, :type, :money)",
                Db.p("bid", CurrentUser.businessId(), "code", req.code(), "name", req.name().trim(), "type", req.type(), "money", req.money()));
        audit.record("ACCOUNT_CREATED", "ACCOUNT", id, Map.of("code", req.code(), "name", req.name().trim()));
        return account(id);
    }

    /** Renames, renumbers or closes an account. Its type is fixed, because past entries depend on it. */
    @PutMapping("/accounts/{id}")
    @Transactional
    public Map<String, Object> updateAccount(@PathVariable Long id, @Valid @RequestBody AccountRequest req) {
        Map<String, Object> a = account(id);
        boolean active = req.active() == null || req.active();
        if (a.get("systemKey") != null && (!active || !a.get("code").equals(req.code()))) {
            throw ApiException.badRequest("SYSTEM_ACCOUNT", "The system posts to this account by itself, so only its name can change");
        }
        codeFree(req.code(), id);
        db.update("update accounts set code = :code, name = :name, active = :active where id = :id",
                Db.p("code", req.code(), "name", req.name().trim(), "active", active, "id", id));
        audit.record("ACCOUNT_UPDATED", "ACCOUNT", id, Map.of("code", req.code(), "name", req.name().trim(), "active", active));
        return account(id);
    }

    private void codeFree(String code, Long selfId) {
        if (db.count("select count(*) from accounts where business_id = :bid and code = :code and id <> :id",
                Db.p("bid", CurrentUser.businessId(), "code", code, "id", selfId)) > 0) {
            throw ApiException.conflict("CODE_TAKEN", "This code is already in use").withKey("error.ACCOUNT_CODE_TAKEN");
        }
    }

    private Map<String, Object> account(Long id) {
        return db.one("select id, code, name, type, system_key, is_money, active from accounts where id = :id and business_id = :bid",
                Db.p("id", id, "bid", CurrentUser.businessId()), () -> ApiException.notFound("Account"));
    }

    // ---------------------------------------------------------------- Journal

    @GetMapping("/journal")
    @Transactional(readOnly = true)
    public PageResponse<Map<String, Object>> journal(
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
            @RequestParam(required = false) String source, @RequestParam(required = false) String q,
            @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "25") int size) {
        var p = Db.p("bid", CurrentUser.businessId(), "branch", branches.filter(), "from", from, "to", to,
                "source", Db.blank(source), "q", Db.like(q));
        PageResponse<Map<String, Object>> result = db.page("""
                select e.id, e.entry_number, e.entry_date, e.source_type, e.source_id, e.memo, e.created_at,
                       u.full_name as user_name, b.name as branch_name
                """, """
                from journal_entries e left join users u on u.id = e.user_id join branches b on b.id = e.branch_id
                where e.business_id = :bid and (cast(:branch as bigint) is null or e.branch_id = :branch)
                  and (cast(:from as date) is null or e.entry_date >= :from) and (cast(:to as date) is null or e.entry_date <= :to)
                  and (cast(:source as varchar) is null or e.source_type = :source)
                  and (cast(:q as varchar) is null or lower(e.memo) like :q or lower(e.entry_number) like :q)
                """, "e.entry_date desc, e.id desc", p, page, size);
        attachLines(result.content());
        return result;
    }

    private void attachLines(List<Map<String, Object>> entries) {
        if (entries.isEmpty()) return;
        Map<Long, List<Map<String, Object>>> byEntry = new HashMap<>();
        for (Map<String, Object> l : db.rows("""
                select l.entry_id, l.account_id, a.code, a.name, a.system_key, l.debit, l.credit
                from journal_lines l join accounts a on a.id = l.account_id
                where l.entry_id in (:ids) order by l.id
                """, Db.p("ids", entries.stream().map(e -> e.get("id")).toList()))) {
            byEntry.computeIfAbsent(Db.id(l, "entryId"), k -> new ArrayList<>()).add(l);
        }
        entries.forEach(e -> e.put("lines", byEntry.getOrDefault(Db.id(e, "id"), List.of())));
    }

    @PostMapping("/journal")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public Map<String, Object> postEntry(@Valid @RequestBody EntryRequest req) {
        AuthUser me = CurrentUser.get();
        BigDecimal debit = Money.zero(), credit = Money.zero();
        Lines lines = new Lines();
        for (LineRequest l : req.lines()) {
            Map<String, Object> a = account(l.accountId());
            String key = (String) a.get("systemKey");
            if (key != null && SystemAccount.valueOf(key).isControl()) {
                throw ApiException.badRequest("CONTROL_ACCOUNT", "\"" + a.get("name")
                        + "\" follows your customers, suppliers and stock. Record the sale, payment or stock change instead.")
                        .withArgs(a.get("name"));
            }
            if (!(Boolean) a.get("active")) {
                throw ApiException.badRequest("ACCOUNT_INACTIVE", "\"" + a.get("name") + "\" is closed").withArgs(a.get("name"));
            }
            BigDecimal d = Money.round(Money.nz(l.debit())), c = Money.round(Money.nz(l.credit()));
            if (d.signum() > 0 && c.signum() > 0) {
                throw ApiException.badRequest("DEBIT_AND_CREDIT", "A line can have a debit or a credit, not both");
            }
            debit = debit.add(d);
            credit = credit.add(c);
            lines.debit(l.accountId(), d).credit(l.accountId(), c);
        }
        if (debit.compareTo(credit) != 0) {
            throw ApiException.badRequest("NOT_BALANCED", "Debits of " + debit + " do not equal credits of " + credit)
                    .withArgs(debit.toPlainString(), credit.toPlainString());
        }
        Long id = ledger.post(me.businessId(), branches.current(), req.date(), req.kind() == null ? "MANUAL" : req.kind(), null,
                req.memo().trim(), me.userId(), lines);
        if (id == null) throw ApiException.badRequest("EMPTY_ENTRY", "The entry has no amounts");
        audit.record("JOURNAL_POSTED", "JOURNAL", id, Map.of("memo", req.memo().trim(), "amount", debit));
        return entry(id);
    }

    /** Cancels an entry typed in by hand by posting its opposite. Other entries are undone where they came from. */
    @PostMapping("/journal/{id}/reverse")
    @Transactional
    public Map<String, Object> reverse(@PathVariable Long id) {
        AuthUser me = CurrentUser.get();
        Map<String, Object> e = entry(id);
        if (!Set.of("MANUAL", "TRANSFER", "INCOME", "OPENING").contains((String) e.get("sourceType"))) {
            throw ApiException.badRequest("NOT_MANUAL", "This entry came from another record. Refund, void or correct that record instead.");
        }
        Lines lines = new Lines();
        for (Map<String, Object> l : linesOf(e)) {
            lines.credit(Db.id(l, "accountId"), Db.dec(l, "debit")).debit(Db.id(l, "accountId"), Db.dec(l, "credit"));
        }
        try {
            Long reversal = ledger.post(me.businessId(), Db.id(e, "branchId"), (LocalDate) e.get("entryDate"), "REVERSAL", id,
                    "Reversal of " + e.get("entryNumber"), me.userId(), lines);
            audit.record("JOURNAL_REVERSED", "JOURNAL", id, Map.of("entry", e.get("entryNumber")));
            return entry(reversal);
        } catch (org.springframework.dao.DuplicateKeyException ex) {
            throw ApiException.conflict("ALREADY_REVERSED", "This entry is already reversed");
        }
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> linesOf(Map<String, Object> entry) {
        return (List<Map<String, Object>>) entry.get("lines");
    }

    private Map<String, Object> entry(Long id) {
        Map<String, Object> e = db.one("""
                select id, entry_number, entry_date, branch_id, source_type, source_id, memo from journal_entries
                where id = :id and business_id = :bid and (cast(:branch as bigint) is null or branch_id = :branch)
                """, Db.p("id", id, "bid", CurrentUser.businessId(), "branch", CurrentUser.get().branchId()),
                () -> ApiException.notFound("Journal entry"));
        attachLines(List.of(e));
        return e;
    }

    /** One account's entries with a running balance. */
    @GetMapping("/ledger/{accountId}")
    @Transactional(readOnly = true)
    public Map<String, Object> accountLedger(@PathVariable Long accountId,
                                             @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
                                             @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        Map<String, Object> a = account(accountId);
        int sign = Set.of("ASSET", "EXPENSE").contains((String) a.get("type")) ? 1 : -1;
        var p = Db.p("id", accountId, "branch", branches.filter(), "from", from == null ? LocalDate.of(1970, 1, 1) : from,
                "to", to == null ? LocalDate.of(9999, 1, 1) : to, "sign", sign);
        String where = "from journal_lines l join journal_entries e on e.id = l.entry_id where l.account_id = :id"
                + " and (cast(:branch as bigint) is null or e.branch_id = :branch)";
        BigDecimal opening = db.money("select :sign * sum(l.debit - l.credit) " + where + " and e.entry_date < :from", p);
        p.addValue("opening", opening);
        List<Map<String, Object>> rows = db.rows("""
                select l.id, e.id as entry_id, e.entry_number, e.entry_date, e.source_type, e.source_id, e.memo, l.debit, l.credit,
                       l.reconciliation_id is not null as reconciled,
                       :opening + :sign * sum(l.debit - l.credit) over (order by e.entry_date, e.id, l.id) as balance
                """ + where + " and e.entry_date between :from and :to order by e.entry_date, e.id, l.id limit 2000", p);
        BigDecimal closing = opening.add(db.money("select :sign * sum(l.debit - l.credit) " + where + " and e.entry_date between :from and :to", p));
        return Map.of("account", a, "opening", opening, "closing", closing, "lines", rows);
    }

    // ---------------------------------------------------------------- Bank reconciliation

    /** What still has to be matched with a bank or mobile money statement. */
    @GetMapping("/reconcile/{accountId}")
    @Transactional(readOnly = true)
    public Map<String, Object> toReconcile(@PathVariable Long accountId) {
        ledger.moneyAccount(CurrentUser.businessId(), accountId);
        var p = Db.p("id", accountId);
        return Map.of("account", account(accountId),
                "reconciledBalance", db.money("select sum(debit - credit) from journal_lines where account_id = :id and reconciliation_id is not null", p),
                "lines", db.rows("""
                        select l.id, e.entry_number, e.entry_date, e.source_type, e.memo, l.debit - l.credit as amount
                        from journal_lines l join journal_entries e on e.id = l.entry_id
                        where l.account_id = :id and l.reconciliation_id is null order by e.entry_date, l.id limit 2000
                        """, p),
                "history", db.rows("""
                        select r.id, r.statement_date, r.statement_balance, r.line_count, r.created_at, u.full_name as user_name
                        from reconciliations r join users u on u.id = r.user_id where r.account_id = :id order by r.id desc limit 24
                        """, p));
    }

    @PostMapping("/reconcile/{accountId}")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public Map<String, Object> reconcile(@PathVariable Long accountId, @Valid @RequestBody ReconcileRequest req) {
        AuthUser me = CurrentUser.get();
        ledger.moneyAccount(me.businessId(), accountId);
        db.rows("select id from accounts where id = :id for update", Db.p("id", accountId));
        Set<Long> ids = new HashSet<>(req.lineIds());
        var p = Db.p("id", accountId, "ids", ids);
        if (db.count("select count(*) from journal_lines where account_id = :id and reconciliation_id is null and id in (:ids)", p) != ids.size()) {
            throw ApiException.conflict("LINES_CHANGED", "Some of these entries were already matched. Reload and try again.");
        }
        BigDecimal cleared = db.money("""
                select sum(debit - credit) from journal_lines where account_id = :id and (reconciliation_id is not null or id in (:ids))
                """, p);
        BigDecimal statement = Money.round(req.statementBalance());
        if (cleared.compareTo(statement) != 0) {
            BigDecimal gap = statement.subtract(cleared);
            throw ApiException.badRequest("DOES_NOT_MATCH", "The matched entries come to " + cleared + ", " + gap.abs()
                    + " away from the statement").withArgs(cleared.toPlainString(), gap.abs().toPlainString());
        }
        long rid = db.insert("""
                insert into reconciliations (business_id, account_id, statement_date, statement_balance, line_count, user_id)
                values (:bid, :account, :date, :balance, :n, :uid)
                """, Db.p("bid", me.businessId(), "account", accountId, "date", req.statementDate(), "balance", statement,
                "n", ids.size(), "uid", me.userId()));
        db.update("update journal_lines set reconciliation_id = :rid where id in (:ids)", p.addValue("rid", rid));
        audit.record("ACCOUNT_RECONCILED", "ACCOUNT", accountId, Map.of("date", req.statementDate(), "balance", statement, "entries", ids.size()));
        return toReconcile(accountId);
    }

    // ---------------------------------------------------------------- Statements

    @GetMapping("/profit-loss")
    public StatementService.ProfitLoss profitLoss(@RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
                                                  @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return statements.profitLoss(from, to);
    }

    @GetMapping("/balance-sheet")
    public StatementService.BalanceSheet balanceSheet(@RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate asOf) {
        return statements.balanceSheet(asOf);
    }

    @GetMapping("/cash-flow")
    public StatementService.CashFlow cashFlow(@RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
                                              @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return statements.cashFlow(from, to);
    }

    @GetMapping("/trial-balance")
    public List<StatementService.TrialRow> trialBalance(@RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate asOf) {
        return statements.trialBalance(asOf);
    }
}
