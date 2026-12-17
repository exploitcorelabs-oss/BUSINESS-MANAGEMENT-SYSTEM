package com.bms;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;

import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

/** Credit sales, expenses, purchasing and cash drawer shifts. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class BusinessFeaturesTest extends ApiTestSupport {

    private Map<String, Object> sale(Long customerId, long productId, int qty, List<?> payments) {
        Map<String, Object> m = new HashMap<>();
        m.put("clientRequestId", UUID.randomUUID().toString());
        m.put("customerId", customerId);
        m.put("items", List.of(Map.of("productId", productId, "quantity", qty)));
        m.put("payments", payments);
        return m;
    }

    private long customer(Session as, String name, String creditLimit) throws Exception {
        Map<String, Object> body = new HashMap<>();
        body.put("name", name);
        body.put("creditLimit", creditLimit);
        return call(post("/api/customers"), as, body, 201).get("id").asLong();
    }

    @Test
    void creditSaleRespectsLimitAndRepaymentsReduceBalance() throws Exception {
        Session owner = register();
        Session cashier = addUser(owner, "CASHIER");
        long soap = createProduct(owner, "Soap", "S1", "10.00", 50, "0");
        long amina = customer(owner, "Amina", "50.00");
        // A cashier cannot grant credit: the limit is ignored.
        long walkIn = customer(cashier, "Juma", "1000.00");
        assertThat(get("/api/customers/" + walkIn, owner).has("creditLimit")).isFalse();

        // Credit needs a customer, and one allowed to buy on credit.
        JsonNode noCustomer = call(post("/api/sales"), cashier, sale(null, soap, 1,
                List.of(Map.of("method", "CREDIT", "amount", "10.00"))), 400);
        assertThat(noCustomer.get("code").asText()).isEqualTo("CREDIT_NEEDS_CUSTOMER");
        JsonNode notAllowed = call(post("/api/sales"), cashier, sale(walkIn, soap, 1,
                List.of(Map.of("method", "CREDIT", "amount", "10.00"))), 400);
        assertThat(notAllowed.get("code").asText()).isEqualTo("CREDIT_NOT_ALLOWED");

        // 30.00: 10 cash now, 20 on credit.
        JsonNode s1 = call(post("/api/sales"), cashier, sale(amina, soap, 3,
                List.of(Map.of("method", "CASH", "amount", "10.00"), Map.of("method", "CREDIT", "amount", "20.00"))), 201);
        assertThat(get("/api/customers/" + amina, owner).get("balance").decimalValue()).isEqualByComparingTo("20.00");

        // 40 more would pass the limit of 50; nothing is saved and stock is unchanged.
        JsonNode over = call(post("/api/sales"), cashier, sale(amina, soap, 4,
                List.of(Map.of("method", "CREDIT", "amount", "40.00"))), 400);
        assertThat(over.get("code").asText()).isEqualTo("CREDIT_LIMIT_EXCEEDED");
        assertThat(get("/api/products/" + soap, owner).get("stockQuantity").asInt()).isEqualTo(47);

        // Repayment by mobile money, then too much is refused.
        call(post("/api/customers/" + amina + "/payments"), cashier,
                Map.of("method", "MOBILE_MONEY", "amount", "15.00", "reference", "QX12"), 201);
        JsonNode tooMuch = call(post("/api/customers/" + amina + "/payments"), cashier,
                Map.of("method", "CASH", "amount", "6.00"), 400);
        assertThat(tooMuch.get("code").asText()).isEqualTo("OVERPAYMENT");

        // Refund one soap to the account: balance 5 - 10 = -5 (store credit).
        long itemId = s1.get("items").get(0).get("id").asLong();
        call(post("/api/sales/" + s1.get("id").asLong() + "/refunds"), owner, Map.of("reason", "Damaged",
                "method", "CREDIT", "items", List.of(Map.of("saleItemId", itemId, "quantity", 1, "restock", false))), 201);

        JsonNode st = get("/api/customers/" + amina + "/statement", cashier);
        assertThat(st.get("balance").decimalValue()).isEqualByComparingTo("-5.00");
        assertThat(st.get("entries")).hasSize(3);
        assertThat(st.get("entries").get(0).get("type").asText()).isEqualTo("REFUND");
        assertThat(st.get("entries").get(2).get("receiptNumber").asText()).isEqualTo("R-000001");

        // Debtors list: owners only, and Amina no longer owes.
        call(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get("/api/customers/debtors"), cashier, null, 403);
        assertThat(get("/api/customers/debtors", owner).get("debtors")).isEmpty();

        // Another sale on credit shows up as a current debt.
        call(post("/api/sales"), cashier, sale(amina, soap, 2, List.of(Map.of("method", "CREDIT", "amount", "20.00"))), 201);
        JsonNode debtors = get("/api/customers/debtors", owner);
        assertThat(debtors.get("totalOwed").decimalValue()).isEqualByComparingTo("15.00");
        assertThat(debtors.get("debtors").get(0).get("current").decimalValue()).isEqualByComparingTo("15.00");

        JsonNode summary = get("/api/reports/summary", owner);
        assertThat(summary.get("creditCollected").decimalValue()).isEqualByComparingTo("15.00");
        assertThat(summary.get("outstandingCredit").decimalValue()).isEqualByComparingTo("15.00");
    }

    @Test
    void expensesAreVoidedNotDeletedAndReduceNetProfit() throws Exception {
        Session owner = register();
        Session cashier = addUser(owner, "CASHIER");
        long bread = createProduct(owner, "Bread", "B1", "5.00", 10, "0"); // cost 1.00
        call(post("/api/sales"), owner, sale(null, bread, 4, List.of(Map.of("method", "CASH", "amount", "20.00"))), 201);

        String today = LocalDate.now().toString();
        call(post("/api/expenses"), cashier, Map.of("expenseDate", today, "category", "Rent", "amount", "5.00",
                "method", "CASH"), 403);
        JsonNode rent = call(post("/api/expenses"), owner, Map.of("expenseDate", today, "category", "Rent",
                "amount", "7.00", "method", "BANK"), 201);
        JsonNode wrong = call(post("/api/expenses"), owner, Map.of("expenseDate", today, "category", "Transport",
                "amount", "100.00", "method", "CASH"), 201);
        call(post("/api/expenses/" + wrong.get("id").asLong() + "/void"), owner, Map.of("reason", "Typed wrong amount"), 200);
        call(post("/api/expenses/" + wrong.get("id").asLong() + "/void"), owner, Map.of("reason", "again"), 409);

        JsonNode list = get("/api/expenses", owner);
        assertThat(list.get("content")).hasSize(1);
        assertThat(list.get("total").decimalValue()).isEqualByComparingTo("7.00");
        assertThat(get("/api/expenses?includeVoided=true", owner).get("content")).hasSize(2);
        assertThat(rent.get("userName").asText()).isEqualTo("Test Owner");

        // Gross profit 4 x (5 - 1) = 16, minus 7 rent.
        JsonNode summary = get("/api/reports/summary?from=" + today + "&to=" + today, owner);
        assertThat(summary.get("expensesTotal").decimalValue()).isEqualByComparingTo("7.00");
        assertThat(summary.get("estimatedNetProfit").decimalValue()).isEqualByComparingTo("9.00");
    }

    @Test
    void purchaseOrderReceivesInPartsAndUpdatesStockAndCost() throws Exception {
        Session owner = register();
        long rice = createProduct(owner, "Rice 2kg", "R1", "8.00", 1, "0"); // low stock threshold 2
        long sugar = createProduct(owner, "Sugar 1kg", "SG1", "3.00", 40, "0");

        JsonNode suggestions = get("/api/purchase-orders/suggestions", owner);
        assertThat(suggestions).hasSize(1);
        assertThat(suggestions.get(0).get("productId").asLong()).isEqualTo(rice);
        assertThat(suggestions.get(0).get("suggestedQuantity").asInt()).isEqualTo(3); // up to 2 x threshold

        long supplier = call(post("/api/suppliers"), owner, Map.of("name", "Mombasa Wholesalers", "phone", "0700000000"), 201)
                .get("id").asLong();
        JsonNode po = call(post("/api/purchase-orders"), owner, Map.of("supplierId", supplier, "items", List.of(
                Map.of("productId", rice, "quantity", 10, "unitCost", "6.50"),
                Map.of("productId", sugar, "quantity", 5, "unitCost", "2.00"))), 201);
        assertThat(po.get("poNumber").asText()).isEqualTo("PO-000001");
        assertThat(po.get("totalCost").decimalValue()).isEqualByComparingTo("75.00");
        // Stock on order counts against the suggestion.
        assertThat(get("/api/purchase-orders/suggestions", owner)).isEmpty();

        long riceLine = po.get("items").get(0).get("id").asLong();
        long sugarLine = po.get("items").get(1).get("id").asLong();
        JsonNode tooMany = call(post("/api/purchase-orders/" + po.get("id").asLong() + "/receive"), owner,
                Map.of("items", List.of(Map.of("itemId", riceLine, "quantity", 11))), 400);
        assertThat(tooMany.get("code").asText()).isEqualTo("RECEIVE_TOO_MANY");

        JsonNode partial = call(post("/api/purchase-orders/" + po.get("id").asLong() + "/receive"), owner,
                Map.of("items", List.of(Map.of("itemId", riceLine, "quantity", 4))), 200);
        assertThat(partial.get("status").asText()).isEqualTo("PARTIALLY_RECEIVED");
        JsonNode riceNow = get("/api/products/" + rice, owner);
        assertThat(riceNow.get("stockQuantity").asInt()).isEqualTo(5);
        assertThat(riceNow.get("costPrice").decimalValue()).isEqualByComparingTo("6.50");

        JsonNode done = call(post("/api/purchase-orders/" + po.get("id").asLong() + "/receive"), owner,
                Map.of("items", List.of(Map.of("itemId", riceLine, "quantity", 6), Map.of("itemId", sugarLine, "quantity", 5)),
                        "updateCostPrices", false), 200);
        assertThat(done.get("status").asText()).isEqualTo("RECEIVED");
        assertThat(get("/api/products/" + sugar, owner).get("costPrice").decimalValue()).isEqualByComparingTo("1.00");
        assertThat(get("/api/products/" + sugar, owner).get("stockQuantity").asInt()).isEqualTo(45);
        call(post("/api/purchase-orders/" + po.get("id").asLong() + "/cancel"), owner, Map.of("reason", "late"), 409);

        JsonNode moves = get("/api/inventory/movements?productId=" + rice, owner);
        assertThat(moves.get("content").get(0).get("reason").asText()).isEqualTo("Received on PO-000001 from Mombasa Wholesalers");
    }

    @Test
    void shiftWorksOutExpectedCashAndVariance() throws Exception {
        Session owner = register();
        Session cashier = addUser(owner, "CASHIER");
        long tea = createProduct(owner, "Tea", "T1", "4.00", 100, "0");
        long amina = customer(owner, "Amina", "100.00");

        // When the business requires a shift, a cashier cannot sell without one.
        call(put("/api/business"), owner, Map.of("name", "Test Shop", "currency", "USD", "timezone", "UTC",
                "defaultTaxRate", "0", "taxLabel", "Tax", "receiptPrefix", "R", "discountsEnabled", true,
                "requireOpenShift", true), 200);
        JsonNode blocked = call(post("/api/sales"), cashier, sale(null, tea, 1,
                List.of(Map.of("method", "CASH", "amount", "4.00"))), 400);
        assertThat(blocked.get("code").asText()).isEqualTo("SHIFT_REQUIRED");

        call(post("/api/shifts/open"), cashier, Map.of("openingFloat", "50.00"), 201);
        call(post("/api/shifts/open"), cashier, Map.of("openingFloat", "50.00"), 409);
        // Cash 12 (paid 20, change 8), card 4, credit 8, cash repayment 3, pay out 5.
        call(post("/api/sales"), cashier, sale(null, tea, 3, List.of(Map.of("method", "CASH", "amount", "20.00"))), 201);
        call(post("/api/sales"), cashier, sale(null, tea, 1, List.of(Map.of("method", "CARD", "amount", "4.00"))), 201);
        call(post("/api/sales"), cashier, sale(amina, tea, 2, List.of(Map.of("method", "CREDIT", "amount", "8.00"))), 201);
        call(post("/api/customers/" + amina + "/payments"), cashier, Map.of("method", "CASH", "amount", "3.00"), 201);
        call(post("/api/shifts/current/movements"), cashier, Map.of("type", "PAY_OUT", "amount", "5.00",
                "reason", "Bought milk"), 201);

        JsonNode current = get("/api/shifts/current", cashier);
        assertThat(current.get("takings").get("salesCount").asInt()).isEqualTo(3);
        assertThat(current.get("takings").get("creditSales").decimalValue()).isEqualByComparingTo("8.00");
        assertThat(current.get("expectedCash").decimalValue()).isEqualByComparingTo("60.00"); // 50 + 12 + 3 - 5

        JsonNode closed = call(post("/api/shifts/current/close"), cashier, Map.of("countedCash", "58.50"), 200);
        assertThat(closed.get("status").asText()).isEqualTo("CLOSED");
        assertThat(closed.get("variance").decimalValue()).isEqualByComparingTo("-1.50");
        call(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get("/api/shifts/current"), cashier, null, 204);

        // The owner sees the cashier's shift in the history.
        assertThat(get("/api/shifts", owner).get("content").get(0).get("userId").asLong()).isEqualTo(cashier.userId());
    }
}
