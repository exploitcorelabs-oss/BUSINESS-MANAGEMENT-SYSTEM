package com.bms.accounting;

import com.bms.common.ApiException;
import com.bms.common.Db;
import com.bms.common.Money;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** The chart of accounts and the journal. Entries are always written in the transaction of whatever caused them. */
@Service
public class LedgerService {
    private final Db db;

    public LedgerService(Db db) {
        this.db = db;
    }

    /** Collects the lines of one entry. Debits are positive, credits negative; repeated accounts are merged. */
    public static final class Lines {
        private final Map<Long, BigDecimal> amounts = new LinkedHashMap<>();

        public Lines debit(Long account, BigDecimal amount) {
            amounts.merge(account, Money.round(amount), BigDecimal::add);
            return this;
        }

        public Lines credit(Long account, BigDecimal amount) {
            return debit(account, amount.negate());
        }
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public void createChart(Long businessId) {
        for (SystemAccount a : SystemAccount.values()) {
            db.update("""
                    insert into accounts (business_id, code, name, type, system_key, is_money)
                    values (:bid, :code, :name, :type, :key, :money) on conflict do nothing
                    """, Db.p("bid", businessId, "code", a.code, "name", a.label, "type", a.type, "key", a.name(), "money", a.money));
        }
        db.update("update businesses set ledger_ready = true where id = :bid", Db.p("bid", businessId));
    }

    public Long account(Long businessId, SystemAccount key) {
        return Db.id(db.one("select id from accounts where business_id = :bid and system_key = :key",
                Db.p("bid", businessId, "key", key.name()),
                () -> new IllegalStateException("Business " + businessId + " has no " + key + " account")), "id");
    }

    /** The expense account for a category such as "Rent", created the first time it is used. */
    @Transactional(propagation = Propagation.MANDATORY)
    public Long expenseAccount(Long businessId, String category) {
        List<Map<String, Object>> found = db.rows("""
                select id from accounts where business_id = :bid and type = 'EXPENSE' and lower(name) = lower(:name) order by id limit 1
                """, Db.p("bid", businessId, "name", category));
        if (!found.isEmpty()) return Db.id(found.get(0), "id");
        // Creating accounts is serialised so two new categories cannot pick the same code.
        db.nextNumber(businessId, "ACCOUNT", "A");
        long code = db.count("""
                select coalesce(max(code::bigint), 6090) + 10 from accounts
                where business_id = :bid and code ~ '^6[0-9]{3,5}$'
                """, Db.p("bid", businessId));
        return db.insert("insert into accounts (business_id, code, name, type) values (:bid, :code, :name, 'EXPENSE')",
                Db.p("bid", businessId, "code", String.valueOf(code), "name", category));
    }

    /** Checks that an account can be used by this business to pay from or into. */
    public Long moneyAccount(Long businessId, Long accountId) {
        return Db.id(db.one("select id from accounts where id = :id and business_id = :bid and is_money and active",
                Db.p("id", accountId, "bid", businessId),
                () -> ApiException.badRequest("NOT_MONEY_ACCOUNT", "Choose a cash, bank or mobile money account")), "id");
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public Long post(Long businessId, Long branchId, LocalDate date, String sourceType, Long sourceId, String memo,
                     Long userId, Lines lines) {
        if (lines.amounts.values().stream().allMatch(a -> a.signum() == 0)) return null;
        String number = db.nextNumber(businessId, "JOURNAL", "JE");
        long id = db.insert("""
                insert into journal_entries (business_id, entry_number, entry_date, branch_id, source_type, source_id, memo, user_id)
                values (:bid, :number, :date, :branch, :type, :source, :memo, :uid)
                """, Db.p("bid", businessId, "number", number, "date", date, "branch", branchId, "type", sourceType,
                "source", sourceId, "memo", memo, "uid", userId));
        lines.amounts.forEach((account, amount) -> {
            if (amount.signum() == 0) return;
            db.update("insert into journal_lines (entry_id, account_id, debit, credit) values (:entry, :account, :debit, :credit)",
                    Db.p("entry", id, "account", account, "debit", amount.max(BigDecimal.ZERO),
                            "credit", amount.negate().max(BigDecimal.ZERO)));
        });
        return id;
    }
}
