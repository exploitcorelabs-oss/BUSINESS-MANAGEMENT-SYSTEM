package com.bms;

import com.bms.security.Totp;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

/** Branches, invoicing, supplier invoices, accounting, staff, permissions and account security. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class PlatformTest extends ApiTestSupport {
    @Autowired JdbcTemplate jdbc;

    private static final LocalDate TODAY = LocalDate.now(ZoneOffset.UTC);

    private static Map<String, Object> m(Object... kv) {
        Map<String, Object> m = new HashMap<>();
        for (int i = 0; i < kv.length; i += 2) m.put((String) kv[i], kv[i + 1]);
        return m;
    }

    private BigDecimal account(Session s, String key) {
        BigDecimal v = jdbc.queryForObject("""
                select coalesce(sum(l.debit - l.credit), 0) from journal_lines l join accounts a on a.id = l.account_id
                where a.business_id = ? and a.system_key = ?""", BigDecimal.class, s.businessId(), key);
        return v;
    }

    private BigDecimal sql(String sql, Session s) {
        return jdbc.queryForObject(sql, BigDecimal.class, s.businessId());
    }

    /** The books must always agree with the stock, customer and supplier records, and balance. */
    private void booksAgree(Session s) throws Exception {
        assertThat(account(s, "INVENTORY")).as("stock").isEqualByComparingTo(
                sql("select coalesce(sum(stock_quantity * coalesce(cost_price, 0)), 0) from products where business_id = ?", s));
        assertThat(account(s, "RECEIVABLE")).as("customers").isEqualByComparingTo(
                sql("select coalesce(sum(balance), 0) from customers where business_id = ?", s));
        assertThat(account(s, "PAYABLE").negate()).as("suppliers").isEqualByComparingTo(
                sql("select coalesce(sum(balance), 0) from suppliers where business_id = ?", s));
        assertThat(sql("select count(*) from products p where business_id = ? and stock_quantity <> (select coalesce(sum(quantity), 0) from branch_stock where product_id = p.id)", s))
                .as("branch stock").isEqualByComparingTo("0");
        assertThat(sql("select coalesce(sum(open_amount), 0) from open_receivables where business_id = ?", s)).as("open invoices")
                .isEqualByComparingTo(sql("select coalesce(sum(greatest(balance, 0)), 0) from customers where business_id = ?", s));
        JsonNode bs = get("/api/accounting/balance-sheet?asOf=" + TODAY.plusDays(1), s);
        assertThat(bs.get("balanced").asBoolean()).isTrue();
        JsonNode cf = get("/api/accounting/cash-flow?from=" + TODAY.minusDays(2) + "&to=" + TODAY.plusDays(1), s);
        assertThat(cf.get("closing").decimalValue().subtract(cf.get("opening").decimalValue())).isEqualByComparingTo(cf.get("net").decimalValue());
        BigDecimal money = sql("""
                select coalesce(sum(l.debit - l.credit), 0) from journal_lines l join accounts a on a.id = l.account_id
                where a.business_id = ? and a.is_money""", s);
        assertThat(cf.get("closing").decimalValue()).as("cash").isEqualByComparingTo(money);
    }

    private long customer(Session s, String name) throws Exception {
        return call(post("/api/customers"), s, m("name", name), 201).get("id").asLong();
    }

    private long supplier(Session s, String name) throws Exception {
        return call(post("/api/suppliers"), s, m("name", name), 201).get("id").asLong();
    }

    private long branch(Session owner, String code) throws Exception {
        return call(post("/api/branches"), owner, m("name", "Branch " + code, "code", code, "type", "STORE"), 201).get("id").asLong();
    }

    private Map<String, Object> cash(long product, int qty, String amount) {
        return m("clientRequestId", UUID.randomUUID().toString(), "items", List.of(m("productId", product, "quantity", qty)),
                "payments", List.of(m("method", "CASH", "amount", amount)));
    }

    private long moneyAccount(Session s, String key) throws Exception {
        for (JsonNode a : get("/api/accounting/money-accounts", s)) if (a.get("systemKey").asText().equals(key)) return a.get("id").asLong();
        throw new AssertionError(key);
    }

    @Test
    void salesRefundsExpensesAndShiftsKeepTheBooksInAgreement() throws Exception {
        Session owner = register();
        long soap = createProduct(owner, "Soap", null, "10.00", 20, "16"); // costs 1.00
        call(post("/api/shifts/open"), owner, m("openingFloat", "0.00"), 201);
        JsonNode sale = call(post("/api/sales"), owner, cash(soap, 4, "50.00"), 201);
        assertThat(account(owner, "CASH")).isEqualByComparingTo("46.40");
        assertThat(account(owner, "SALES").negate()).isEqualByComparingTo("40.00");
        assertThat(account(owner, "TAX_PAYABLE").negate()).isEqualByComparingTo("6.40");
        call(post("/api/sales/" + sale.get("id").asLong() + "/refunds"), owner, m("reason", "Damaged", "method", "CASH", "items",
                List.of(m("saleItemId", sale.get("items").get(0).get("id").asLong(), "quantity", 1, "restock", true))), 201);
        long expense = call(post("/api/expenses"), owner, m("expenseDate", TODAY, "category", "Rent", "amount", "12.00", "method", "CASH"), 201).get("id").asLong();
        call(post("/api/shifts/current/close"), owner, m("countedCash", "30.00"), 200);
        booksAgree(owner);

        JsonNode pl = get("/api/accounting/profit-loss?from=" + TODAY + "&to=" + TODAY, owner);
        assertThat(pl.get("totalIncome").decimalValue()).isEqualByComparingTo("30.00");
        // 3 sold at cost 1.00 and a drawer 4.80 short of 34.80.
        assertThat(pl.get("totalCostOfSales").decimalValue()).isEqualByComparingTo("7.80");
        assertThat(pl.get("netProfit").decimalValue()).isEqualByComparingTo("10.20");
        call(post("/api/expenses/" + expense + "/void"), owner, m("reason", "Wrong"), 200);
        assertThat(get("/api/accounting/profit-loss?from=" + TODAY + "&to=" + TODAY, owner).get("netProfit").decimalValue()).isEqualByComparingTo("22.20");

        // A new cost price revalues the stock on hand.
        JsonNode p = get("/api/products/" + soap, owner);
        call(put("/api/products/" + soap), owner, m("name", "Soap", "sellingPrice", "10.00", "costPrice", "1.50", "lowStockThreshold", 2, "version", p.get("version").asLong()), 200);
        call(post("/api/inventory/adjust"), owner, m("productId", soap, "quantityChange", -2, "reason", "Broken"), 201);
        booksAgree(owner);

        JsonNode dash = get("/api/dashboard?from=" + TODAY.minusDays(6) + "&to=" + TODAY, owner);
        assertThat(dash.get("current").get("revenue").decimalValue()).isEqualByComparingTo("30.00");
        assertThat(dash.get("series")).hasSize(7);
        assertThat(dash.get("stock").get("value").decimalValue()).isEqualByComparingTo("22.50");
    }

    @Test
    void quoteBecomesOrderThenInvoiceAndIsPaidOldestFirst() throws Exception {
        Session owner = register();
        long chair = createProduct(owner, "Chair", null, "100.00", 10, "0");
        long amina = customer(owner, "Amina Ltd");
        JsonNode quote = call(post("/api/sales-documents"), owner, m("type", "QUOTE", "customerId", amina, "items",
                List.of(m("productId", chair, "quantity", 2, "unitPrice", "90.00", "discount", "10.00"))), 201);
        assertThat(quote.get("total").decimalValue()).isEqualByComparingTo("170.00");
        assertThat(get("/api/products/" + chair, owner).get("stockQuantity").asInt()).isEqualTo(10);
        call(post("/api/sales-documents/" + quote.get("id") + "/status"), owner, m("status", "ACCEPTED"), 200);
        JsonNode order = call(post("/api/sales-documents/" + quote.get("id") + "/order"), owner, null, 201);
        JsonNode invoice = call(post("/api/sales-documents/" + order.get("id") + "/invoice"), owner, m("clientRequestId", UUID.randomUUID()), 201);
        assertThat(invoice.get("kind").asText()).isEqualTo("INVOICE");
        assertThat(invoice.get("receiptNumber").asText()).startsWith("INV-");
        assertThat(invoice.get("total").decimalValue()).isEqualByComparingTo("170.00");
        assertThat(invoice.get("dueDate").asText()).isEqualTo(TODAY.plusDays(30).toString());
        call(post("/api/sales-documents/" + order.get("id") + "/invoice"), owner, m("clientRequestId", UUID.randomUUID()), 409);
        JsonNode second = call(post("/api/invoices"), owner, m("clientRequestId", UUID.randomUUID(), "customerId", amina, "items",
                List.of(m("productId", chair, "quantity", 1, "unitPrice", "100.00"))), 201);

        call(post("/api/customers/" + amina + "/payments"), owner, m("method", "BANK", "amount", "200.00"), 201);
        JsonNode open = get("/api/invoices?state=OPEN", owner).get("content");
        assertThat(open).hasSize(1);
        assertThat(open.get(0).get("id").asLong()).isEqualTo(second.get("id").asLong());
        assertThat(open.get(0).get("openAmount").decimalValue()).isEqualByComparingTo("70.00");
        // Returning the first invoice's goods to the account lowers that invoice; the payment then covers more.
        call(post("/api/sales/" + invoice.get("id") + "/refunds"), owner, m("reason", "Returned", "method", "CREDIT", "items",
                List.of(m("saleItemId", invoice.get("items").get(0).get("id").asLong(), "quantity", 1, "restock", true))), 201);
        assertThat(get("/api/invoices/summary", owner).get("openAmount").decimalValue()).isZero();
        assertThat(get("/api/customers/" + amina + "/profile", owner).get("saleCount").asInt()).isEqualTo(2);
        assertThat(account(owner, "BANK")).isEqualByComparingTo("200.00");
    }

    @Test
    void purchasesRunFromOrderToInvoiceToPayment() throws Exception {
        Session owner = register();
        long rice = createProduct(owner, "Rice", null, "5.00", 10, "0"); // 10 at 1.00
        long acme = supplier(owner, "Acme");
        JsonNode po = call(post("/api/purchase-orders"), owner, m("supplierId", acme, "items", List.of(m("productId", rice, "quantity", 20, "unitCost", "2.00"))), 201);
        call(post("/api/purchase-orders/" + po.get("id") + "/receive"), owner, m("items",
                List.of(m("itemId", po.get("items").get(0).get("id").asLong(), "quantity", 20, "batchNumber", "B7", "expiryDate", TODAY.plusDays(10)))), 200);
        assertThat(account(owner, "GOODS_NOT_BILLED").negate()).isEqualByComparingTo("40.00");
        booksAgree(owner);
        JsonNode bill = call(post("/api/bills"), owner, m("supplierId", acme, "purchaseOrderId", po.get("id").asLong(), "supplierRef", "X-1",
                "billDate", TODAY, "netAmount", "40.00", "taxAmount", "6.40"), 201);
        assertThat(account(owner, "GOODS_NOT_BILLED")).isZero();
        assertThat(get("/api/suppliers/" + acme, owner).get("balance").decimalValue()).isEqualByComparingTo("46.40");
        long bank = moneyAccount(owner, "BANK");
        assertThat(call(post("/api/suppliers/" + acme + "/payments"), owner, m("amount", "100.00", "accountId", bank), 400).get("code").asText()).isEqualTo("OVERPAYMENT");
        call(post("/api/suppliers/" + acme + "/payments"), owner, m("amount", "20.00", "accountId", bank), 201);
        assertThat(get("/api/bills", owner).get("content").get(0).get("openAmount").decimalValue()).isEqualByComparingTo("26.40");
        call(post("/api/purchase-returns"), owner, m("supplierId", acme, "reason", "Wet bags", "items", List.of(m("productId", rice, "quantity", 5, "unitCost", "2.00"))), 201);
        booksAgree(owner);
        // The batch that expires first was used for the return.
        assertThat(get("/api/inventory/batches", owner).get(0).get("quantityRemaining").asInt()).isEqualTo(15);
        long batch = get("/api/inventory/batches?withinDays=30", owner).get(0).get("id").asLong();
        call(post("/api/inventory/batches/" + batch + "/write-off"), owner, m("reason", "Expired"), 200);
        assertThat(get("/api/products/" + rice, owner).get("stockQuantity").asInt()).isEqualTo(10);
        call(post("/api/bills/" + bill.get("id") + "/void"), owner, m("reason", "Twice"), 200);
        call(post("/api/bills"), owner, m("supplierId", acme, "expenseCategory", "Electricity", "billDate", TODAY, "netAmount", "9.00"), 201);
        booksAgree(owner);
        assertThat(get("/api/goods-receipts", owner).get("content").get(0).get("items").get(0).get("quantity").asInt()).isEqualTo(20);
    }

    @Test
    void branchesHaveTheirOwnStockAndPeople() throws Exception {
        Session owner = register();
        long tea = createProduct(owner, "Tea", null, "3.00", 10, "0");
        long main = get("/api/branches", owner).get(0).get("id").asLong();
        long north = branch(owner, "N1");
        String email = "north-" + UUID.randomUUID() + "@test.local", username = "north" + (System.nanoTime() % 1_000_000_000);
        call(post("/api/users"), owner, m("fullName", "North Manager", "email", email, "role", "MANAGER", "password", "Password1!",
                "branchId", north, "username", username), 201);
        JsonNode login = call(post("/api/auth/login"), null, m("email", username.toUpperCase(), "password", "Password1!"), 200);
        Session manager = new Session(login.get("token").asText(), owner.businessId(), login.get("user").get("id").asLong());

        assertThat(call(post("/api/sales"), manager, cash(tea, 1, "3.00"), 409).get("code").asText()).isEqualTo("INSUFFICIENT_STOCK");
        JsonNode t = call(post("/api/transfers"), owner, m("fromBranchId", main, "toBranchId", north, "items", List.of(m("productId", tea, "quantity", 4))), 201);
        assertThat(get("/api/products/" + tea, owner).get("stockQuantity").asInt()).isEqualTo(6);
        assertThat(account(owner, "STOCK_IN_TRANSIT")).isEqualByComparingTo("4.00");
        booksAgree(owner);
        assertThat(get("/api/notifications", manager).get("items").toString()).contains("TRANSFER_IN");
        call(post("/api/transfers/" + t.get("id") + "/receive"), manager, null, 200);
        call(post("/api/transfers/" + t.get("id") + "/receive"), manager, null, 409);
        assertThat(account(owner, "STOCK_IN_TRANSIT")).isZero();
        JsonNode northSale = call(post("/api/sales"), manager, cash(tea, 1, "3.00"), 201);
        JsonNode mainSale = call(post("/api/sales"), owner, cash(tea, 1, "3.00"), 201);
        booksAgree(owner);

        // The manager of one branch cannot see, or reach by header, another one.
        call(get("/api/sales/" + mainSale.get("id")), manager, null, 404);
        assertThat(get("/api/sales", manager).get("totalElements").asInt()).isEqualTo(1);
        assertThat(call(get("/api/sales").header("X-Branch-Id", main), manager, null, 200).get("totalElements").asInt()).isEqualTo(1);
        call(post("/api/transfers"), manager, m("fromBranchId", main, "toBranchId", north, "items", List.of(m("productId", tea, "quantity", 1))), 403);
        call(get("/api/sales/" + northSale.get("id")), owner, null, 200);
        assertThat(call(get("/api/dashboard?from=" + TODAY + "&to=" + TODAY).header("X-Branch-Id", north), owner, null, 200)
                .get("current").get("revenue").decimalValue()).isEqualByComparingTo("3.00");
        assertThat(get("/api/reports/run/sales-by-branch?from=" + TODAY + "&to=" + TODAY, owner).get("rows")).hasSize(2);
        // Another business's branch does not exist here.
        call(get("/api/sales").header("X-Branch-Id", main), register(), null, 404);
    }

    @Test
    void ownersDecideWhatRolesMayDoAndWhichModulesAreOn() throws Exception {
        Session owner = register();
        Session accountant = addUser(owner, "ACCOUNTANT");
        Session keeper = addUser(owner, "STOCK_KEEPER");
        Session seller = addUser(owner, "SALESPERSON");
        Session manager = addUser(owner, "MANAGER");
        String pl = "/api/accounting/profit-loss?from=" + TODAY + "&to=" + TODAY;
        call(get(pl), accountant, null, 200);
        for (Session s : List.of(keeper, seller, manager)) call(get(pl), s, null, 403);
        call(get("/api/dashboard?from=" + TODAY + "&to=" + TODAY), seller, null, 403);
        call(get("/api/inventory/movements"), seller, null, 403);
        call(get("/api/inventory/movements"), keeper, null, 200);
        call(get("/api/hr/payroll"), manager, null, 403);
        call(get("/api/roles"), manager, null, 403);
        call(get("/api/my/day"), seller, null, 200);

        List<String> perms = new ArrayList<>();
        for (JsonNode r : get("/api/roles", owner)) if (r.get("role").asText().equals("MANAGER")) r.get("permissions").forEach(p -> perms.add(p.asText()));
        perms.add("ACCOUNTING");
        perms.remove("SALES_REFUND");
        call(put("/api/roles/MANAGER"), owner, m("permissions", perms), 200);
        call(get(pl), manager, null, 200);
        call(post("/api/sales/1/refunds"), manager, m(), 403);
        call(put("/api/roles/OWNER"), owner, m("permissions", List.of()), 400);

        call(put("/api/business/modules"), owner, m("modules", List.of("POS")), 200);
        assertThat(call(post("/api/expenses"), owner, m("expenseDate", TODAY, "category", "Rent", "amount", "5", "method", "CASH"), 403).get("code").asText()).isEqualTo("MODULE_OFF");
        call(get("/api/expenses"), owner, null, 200);
    }

    @Test
    void staffClockInTakeLeaveAndGetPaid() throws Exception {
        Session owner = register();
        Session cashier = addUser(owner, "CASHIER");
        assertThat(get("/api/my/work", cashier).get("linked").asBoolean()).isFalse();
        long emp = call(post("/api/hr/employees"), owner, m("fullName", "Cara", "employmentType", "FULL_TIME", "leaveDays", 21,
                "baseSalary", "500.00", "userId", cashier.userId()), 201).get("id").asLong();
        call(post("/api/my/clock-in"), cashier, null, 200);
        call(post("/api/my/clock-in"), cashier, null, 409);
        assertThat(call(post("/api/my/clock-out"), cashier, null, 200).get("today").has("clockOut")).isTrue();
        long leave = call(post("/api/my/leave"), cashier, m("type", "ANNUAL", "fromDate", TODAY.plusDays(7), "toDate", TODAY.plusDays(13)), 201).get("id").asLong();
        call(post("/api/my/leave"), cashier, m("type", "SICK", "fromDate", TODAY.plusDays(8), "toDate", TODAY.plusDays(8)), 409);
        call(post("/api/hr/leave/" + leave + "/decision"), cashier, m("approve", true), 403);
        call(post("/api/hr/leave/" + leave + "/decision"), owner, m("approve", true), 200);
        assertThat(get("/api/hr/leave", owner).get("content").get(0).get("days").asInt()).isEqualTo(6);
        // A manager sees staff but not salaries.
        Session manager = addUser(owner, "MANAGER");
        assertThat(get("/api/hr/employees", manager).get("content").get(0).has("baseSalary")).isFalse();
        assertThat(get("/api/hr/employees/" + emp, owner).get("baseSalary").decimalValue()).isEqualByComparingTo("500");

        String month = TODAY.toString().substring(0, 7);
        JsonNode run = call(post("/api/hr/payroll"), owner, m("month", month), 201);
        call(post("/api/hr/payroll"), owner, m("month", month), 409);
        call(put("/api/hr/payroll/" + run.get("id") + "/slips/" + run.get("slips").get(0).get("id")), owner,
                m("base", "500.00", "allowances", "50.00", "deductions", "30.00"), 200);
        call(post("/api/hr/payroll/" + run.get("id") + "/pay"), owner, m("accountId", moneyAccount(owner, "BANK")), 200);
        call(delete("/api/hr/payroll/" + run.get("id")), owner, null, 409);
        assertThat(account(owner, "SALARIES")).isEqualByComparingTo("550.00");
        assertThat(account(owner, "BANK")).isEqualByComparingTo("-520.00");
        assertThat(get("/api/my/work", cashier).get("payslips").get(0).get("net").decimalValue()).isEqualByComparingTo("520");
    }

    @Test
    void journalEntriesBalanceAndBankIsReconciled() throws Exception {
        Session owner = register();
        long bank = moneyAccount(owner, "BANK"), cash = moneyAccount(owner, "CASH");
        long capital = 0, stock = 0;
        for (JsonNode a : get("/api/accounting/accounts", owner)) {
            if (a.get("code").asText().equals("3100")) capital = a.get("id").asLong();
            if (a.get("code").asText().equals("1200")) stock = a.get("id").asLong();
        }
        assertThat(call(post("/api/accounting/journal"), owner, m("date", TODAY, "memo", "x", "lines",
                List.of(m("accountId", bank, "debit", "10"), m("accountId", capital, "credit", "9"))), 400).get("code").asText()).isEqualTo("NOT_BALANCED");
        assertThat(call(post("/api/accounting/journal"), owner, m("date", TODAY, "memo", "x", "lines",
                List.of(m("accountId", stock, "debit", "10"), m("accountId", capital, "credit", "10"))), 400).get("code").asText()).isEqualTo("CONTROL_ACCOUNT");
        call(post("/api/accounting/journal"), owner, m("date", TODAY, "memo", "Start money", "lines",
                List.of(m("accountId", bank, "debit", "1000"), m("accountId", capital, "credit", "1000"))), 201);
        JsonNode transfer = call(post("/api/accounting/journal"), owner, m("date", TODAY, "memo", "To the till", "kind", "TRANSFER", "lines",
                List.of(m("accountId", cash, "debit", "200"), m("accountId", bank, "credit", "200"))), 201);
        call(post("/api/accounting/journal/" + transfer.get("id") + "/reverse"), owner, null, 200);
        call(post("/api/accounting/journal/" + transfer.get("id") + "/reverse"), owner, null, 409);
        JsonNode lines = get("/api/accounting/reconcile/" + bank, owner).get("lines");
        assertThat(lines).hasSize(3);
        assertThat(call(post("/api/accounting/reconcile/" + bank), owner, m("statementDate", TODAY, "statementBalance", "900",
                "lineIds", List.of(lines.get(0).get("id").asLong())), 400).get("code").asText()).isEqualTo("DOES_NOT_MATCH");
        call(post("/api/accounting/reconcile/" + bank), owner, m("statementDate", TODAY, "statementBalance", "1000",
                "lineIds", List.of(lines.get(0).get("id").asLong())), 201);
        assertThat(get("/api/accounting/reconcile/" + bank, owner).get("lines")).hasSize(2);
        booksAgree(owner);
        // Another business cannot use or read these accounts.
        Session other = register();
        call(get("/api/accounting/ledger/" + bank), other, null, 404);
        call(post("/api/accounting/journal"), other, m("date", TODAY, "memo", "x", "lines",
                List.of(m("accountId", bank, "debit", "10"), m("accountId", cash, "credit", "10"))), 404);
    }

    @Test
    void twoStepSignInNeedsAFreshCode() throws Exception {
        Session owner = register();
        String email = get("/api/auth/me", owner).get("user").get("email").asText();
        String secret = call(post("/api/auth/2fa/setup"), owner, null, 200).get("secret").asText();
        long step = Instant.now().getEpochSecond() / 30;
        call(post("/api/auth/2fa/enable"), owner, m("code", "000"), 400);
        JsonNode codes = call(post("/api/auth/2fa/enable"), owner, m("code", Totp.code(secret, step)), 200).get("recoveryCodes");
        assertThat(codes).hasSize(8);
        JsonNode first = call(post("/api/auth/login"), null, m("email", email, "password", "Password1!"), 200);
        assertThat(first.has("token")).isFalse();
        String challenge = first.get("challenge").asText();
        // The challenge is not a token.
        call(get("/api/auth/me"), new Session(challenge, 0, 0), null, 401);
        // The code used to switch it on is spent.
        call(post("/api/auth/login/2fa"), null, m("challenge", challenge, "code", Totp.code(secret, step)), 400);
        assertThat(call(post("/api/auth/login/2fa"), null, m("challenge", challenge, "code", codes.get(0).asText().toLowerCase()), 200).has("token")).isTrue();
        call(post("/api/auth/login/2fa"), null, m("challenge", challenge, "code", codes.get(0).asText()), 400);
        call(post("/api/auth/2fa/disable"), owner, m("password", "wrong"), 400);
        call(post("/api/auth/2fa/disable"), owner, m("password", "Password1!"), 204);
        assertThat(call(post("/api/auth/login"), null, m("email", email, "password", "Password1!"), 200).has("token")).isTrue();
    }

    @Test
    void changingThePasswordSignsOtherDevicesOut() throws Exception {
        Session owner = register();
        Thread.sleep(1100); // token times are whole seconds
        String fresh = call(post("/api/auth/change-password"), owner, m("currentPassword", "Password1!", "newPassword", "Password2!"), 200).get("token").asText();
        call(get("/api/auth/me"), owner, null, 401);
        get("/api/auth/me", new Session(fresh, owner.businessId(), owner.userId()));
        // Without a mail server the app says so.
        assertThat(get("/api/auth/config", null).get("emailEnabled").asBoolean()).isFalse();
        assertThat(call(post("/api/auth/forgot-password"), null, m("email", "a@b.co"), 400).get("code").asText()).isEqualTo("EMAIL_NOT_SET_UP");
        call(post("/api/auth/reset-password"), null, m("token", "nope", "password", "Password3!"), 400);
    }

    @Test
    void servicesVariantsImportAndEveryReportWork() throws Exception {
        Session owner = register();
        long repair = call(post("/api/products"), owner, m("name", "Repair", "sellingPrice", "20.00", "lowStockThreshold", 0, "trackStock", false), 201).get("id").asLong();
        call(post("/api/sales"), owner, cash(repair, 2, "40.00"), 201);
        call(post("/api/inventory/adjust"), owner, m("productId", repair, "quantityChange", 1, "reason", "x"), 400);
        JsonNode shirts = call(post("/api/products/variants"), owner, m("name", "Shirt", "lowStockThreshold", 1, "variants",
                List.of(m("label", "S", "sellingPrice", "9.00", "costPrice", "4.00", "initialStock", 3), m("label", "M", "sellingPrice", "9.00", "sku", "SH-M"))), 201);
        assertThat(get("/api/products?familyId=" + shirts.get(0).get("familyId"), owner).get("totalElements").asInt()).isEqualTo(2);
        call(post("/api/products/import"), owner, m("products", List.of(m("name", "A", "sellingPrice", "1.00", "lowStockThreshold", 0),
                m("name", "B", "sellingPrice", "1.00", "lowStockThreshold", 0, "sku", "sh-m"))), 400);
        assertThat(get("/api/products?q=A", owner).toString()).doesNotContain("\"name\":\"A\"");
        call(post("/api/inventory/count"), owner, m("reason", "Count", "items", List.of(m("productId", shirts.get(0).get("id").asLong(), "counted", 5))), 200);
        long c = customer(owner, "Ben");
        call(post("/api/customers/" + c + "/opening-balance"), owner, m("amount", "15.00"), 201);
        call(post("/api/customers/" + c + "/opening-balance"), owner, m("amount", "15.00"), 409);
        call(post("/api/activities/" + c), owner, m("type", "CALL", "body", "Ask about the order", "dueDate", TODAY), 201);
        assertThat(get("/api/notifications", owner).get("items").toString()).contains("FOLLOW_UP");
        assertThat(get("/api/search?q=shirt", owner)).hasSize(2);
        booksAgree(owner);
        JsonNode keys = get("/api/reports/run", owner);
        assertThat(keys.size()).isGreaterThan(20);
        for (JsonNode key : keys) {
            JsonNode r = get("/api/reports/run/" + key.asText() + "?from=" + TODAY.minusDays(30) + "&to=" + TODAY, owner);
            for (JsonNode row : r.get("rows")) row.fieldNames().forEachRemaining(f ->
                    assertThat(r.get("columns").findValuesAsText("key")).as(key.asText()).contains(f));
        }
    }

    @Test
    void oneBusinessCannotReachAnothersRecords() throws Exception {
        Session a = register(), b = register();
        long product = createProduct(a, "Secret", null, "1.00", 5, "0"), cust = customer(a, "Ann"), sup = supplier(a, "Sam");
        long emp = call(post("/api/hr/employees"), a, m("fullName", "E", "employmentType", "CASUAL", "leaveDays", 0), 201).get("id").asLong();
        JsonNode quote = call(post("/api/sales-documents"), a, m("type", "QUOTE", "customerId", cust, "items", List.of(m("productId", product, "quantity", 1, "unitPrice", "1"))), 201);
        for (String url : List.of("/api/products/" + product + "/stock", "/api/customers/" + cust + "/profile", "/api/suppliers/" + sup + "/statement",
                "/api/hr/employees/" + emp, "/api/sales-documents/" + quote.get("id"))) {
            call(get(url), b, null, 404);
        }
        call(post("/api/invoices"), b, m("clientRequestId", UUID.randomUUID(), "customerId", customer(b, "Bo"), "items",
                List.of(m("productId", product, "quantity", 1, "unitPrice", "1"))), 400);
        call(post("/api/bills"), b, m("supplierId", sup, "billDate", TODAY, "netAmount", "5"), 404);
        call(post("/api/activities/" + cust), b, m("type", "NOTE", "body", "x"), 404);
        assertThat(get("/api/search?q=secret", b)).isEmpty();
    }
}
