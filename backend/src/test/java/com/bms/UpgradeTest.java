package com.bms;

import com.bms.accounting.LedgerBackfill;
import com.bms.accounting.LedgerService;
import com.bms.accounting.PostingService;
import com.bms.common.Db;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.transaction.support.TransactionTemplate;

import java.math.BigDecimal;

import static org.assertj.core.api.Assertions.assertThat;

/** A database from before the ledger existed must come out of the upgrade with books that match its records. */
class UpgradeTest {
    private static String env(String name, String fallback) {
        return System.getenv().getOrDefault(name, fallback);
    }

    @Test
    void oldRecordsArePostedToTheLedger() {
        String url = env("TEST_DB_URL", "jdbc:postgresql://localhost:5432/bms_test"), user = env("TEST_DB_USER", "bms"), password = env("TEST_DB_PASSWORD", "bms");
        new JdbcTemplate(new DriverManagerDataSource(url, user, password)).execute("drop schema if exists upgrade_test cascade");
        var ds = new DriverManagerDataSource(url + (url.contains("?") ? "&" : "?") + "currentSchema=upgrade_test", user, password);
        Flyway.configure().dataSource(ds).schemas("upgrade_test").target("4").load().migrate();
        JdbcTemplate jdbc = new JdbcTemplate(ds);
        jdbc.execute("""
                insert into businesses (id, name, currency, timezone, next_receipt_number) values (1, 'Old shop', 'KES', 'Africa/Nairobi', 2);
                insert into users (id, business_id, email, password_hash, full_name, role) values (1, 1, 'o@x', 'x', 'Old Owner', 'OWNER');
                insert into customers (id, business_id, name, balance, credit_limit) values (1, 1, 'Ann', 6, 100);
                insert into products (id, business_id, name, selling_price, cost_price, stock_quantity, tax_rate) values (1, 1, 'Soap', 10, 4, 17, 0);
                insert into stock_movements (business_id, product_id, quantity_change, quantity_after, type, user_id) values
                    (1, 1, 10, 10, 'INITIAL', 1), (1, 1, 10, 20, 'RECEIVE', 1);
                insert into sales (id, business_id, receipt_number, client_request_id, cashier_id, customer_id, status, subtotal, total, amount_paid, amount_tendered, prices_include_tax)
                    values (1, 1, 'R-1', '00000000-0000-0000-0000-000000000001', 1, 1, 'COMPLETED', 30, 30, 30, 30, false);
                insert into sale_items (sale_id, line_no, product_id, product_name, unit_price, cost_price, quantity, tax_rate, tax_amount, line_total) values (1, 1, 1, 'Soap', 10, 3, 3, 0, 0, 30);
                insert into sale_payments (sale_id, method, amount, amount_tendered) values (1, 'CASH', 20, 20), (1, 'CREDIT', 10, 10);
                insert into stock_movements (business_id, product_id, quantity_change, quantity_after, type, user_id, sale_id) values (1, 1, -3, 17, 'SALE', 1, 1);
                insert into customer_ledger (business_id, customer_id, type, amount, balance_after, sale_id, user_id) values (1, 1, 'CREDIT_SALE', 10, 10, 1, 1);
                insert into customer_ledger (business_id, customer_id, type, amount, balance_after, method, user_id) values (1, 1, 'PAYMENT', -4, 6, 'MOBILE_MONEY', 1);
                insert into expenses (business_id, expense_date, category, amount, method, user_id) values (1, '2026-01-05', 'Rent', 7, 'CASH', 1);
                """);
        Flyway.configure().dataSource(ds).schemas("upgrade_test").load().migrate();

        Db db = new Db(new NamedParameterJdbcTemplate(ds));
        LedgerService ledger = new LedgerService(db);
        LedgerBackfill backfill = new LedgerBackfill(db, ledger, new PostingService(db, ledger), new TransactionTemplate(new DataSourceTransactionManager(ds)));
        backfill.run(null);
        int entries = jdbc.queryForObject("select count(*) from journal_entries", Integer.class);
        backfill.run(null); // a second start changes nothing
        assertThat(jdbc.queryForObject("select count(*) from journal_entries", Integer.class)).isEqualTo(entries);

        assertThat(balance(jdbc, "CASH")).isEqualByComparingTo("13");
        assertThat(balance(jdbc, "MOBILE_MONEY")).isEqualByComparingTo("4");
        assertThat(balance(jdbc, "RECEIVABLE")).isEqualByComparingTo("6");
        assertThat(balance(jdbc, "INVENTORY")).isEqualByComparingTo("68");
        assertThat(balance(jdbc, "SALES")).isEqualByComparingTo("-30");
        assertThat(balance(jdbc, "COST_OF_SALES")).isEqualByComparingTo("9");
        assertThat(jdbc.queryForObject("select sum(debit - credit) from journal_lines", BigDecimal.class)).isZero();
        assertThat(jdbc.queryForObject("select quantity from branch_stock", Integer.class)).isEqualTo(17);
        jdbc.execute("drop schema upgrade_test cascade");
    }

    private static BigDecimal balance(JdbcTemplate jdbc, String key) {
        return jdbc.queryForObject("select coalesce(sum(debit - credit), 0) from journal_lines l join accounts a on a.id = l.account_id where a.system_key = ?",
                BigDecimal.class, key);
    }
}
