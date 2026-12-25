package com.bms.accounting;

import com.bms.common.Db;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.Map;

/** On the first start after the accounting upgrade, posts each existing business's history to its new ledger. */
@Component
@Order(1)
public class LedgerBackfill implements ApplicationRunner {
    private static final Logger log = LoggerFactory.getLogger(LedgerBackfill.class);

    private final Db db;
    private final LedgerService ledger;
    private final PostingService postings;
    private final TransactionTemplate tx;

    public LedgerBackfill(Db db, LedgerService ledger, PostingService postings, TransactionTemplate tx) {
        this.db = db;
        this.ledger = ledger;
        this.postings = postings;
        this.tx = tx;
    }

    @Override
    public void run(ApplicationArguments args) {
        for (Map<String, Object> b : db.rows("select id from businesses where not ledger_ready order by id", Db.p())) {
            Long id = Db.id(b, "id");
            tx.executeWithoutResult(status -> {
                // Locked, so two instances starting together do not both post the history.
                if (db.rows("select id from businesses where id = :id and not ledger_ready for update", Db.p("id", id)).isEmpty()) return;
                ledger.createChart(id);
                postings.backfill(id);
                log.info("Posted the history of business {} to its ledger", id);
            });
        }
    }
}
