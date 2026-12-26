package com.bms.business;

import com.bms.accounting.LedgerService;
import com.bms.common.Db;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/** Saves a new business together with what it cannot work without: a main branch and a chart of accounts. */
@Component
public class BusinessSetup {
    private final BusinessRepository businesses;
    private final LedgerService ledger;
    private final Db db;

    public BusinessSetup(BusinessRepository businesses, LedgerService ledger, Db db) {
        this.businesses = businesses;
        this.ledger = ledger;
        this.db = db;
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public Business create(Business b, String language) {
        businesses.saveAndFlush(b);
        db.insert("""
                insert into branches (business_id, name, code, address, phone, is_default)
                values (:bid, :name, 'MAIN', :address, :phone, true)
                """, Db.p("bid", b.getId(), "name", "sw".equals(language) ? "Tawi kuu" : "Main branch", "address", b.getAddress(), "phone", b.getPhone()));
        ledger.createChart(b.getId());
        return b;
    }
}
