package com.bms;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class SalesFlowTest extends ApiTestSupport {

    private static Map<String, Object> item(long productId, int qty) {
        return Map.of("productId", productId, "quantity", qty);
    }

    private static Map<String, Object> pay(String method, String amount) {
        return Map.of("method", method, "amount", amount);
    }

    private Map<String, Object> sale(List<?> items, List<?> payments) {
        return Map.of("clientRequestId", UUID.randomUUID().toString(), "items", items, "payments", payments);
    }

    @Test
    void productBarcodeIsUniqueAndDuplicateReturnsExistingProduct() throws Exception {
        Session owner = register();
        long id = createProduct(owner, "Water", "111", "1.00", 10, "0");
        JsonNode conflict = call(post("/api/products"), owner, Map.of("name", "Other", "barcode", "111",
                "sellingPrice", "2.00", "lowStockThreshold", 0), 409);
        assertThat(conflict.get("code").asText()).isEqualTo("BARCODE_EXISTS");
        assertThat(conflict.get("details").get("product").get("id").asLong()).isEqualTo(id);

        JsonNode found = get("/api/products/barcode/111", owner);
        assertThat(found.get("name").asText()).isEqualTo("Water");
        // Product without a barcode is allowed; negative prices are not.
        createProduct(owner, "Loose item", null, "0.50", 0, "0");
        call(post("/api/products"), owner, Map.of("name", "Bad", "sellingPrice", "-1", "lowStockThreshold", 0), 400);
    }

    @Test
    void completedSaleRecordsReceiptPaymentsStockAndSnapshot() throws Exception {
        Session owner = register();
        Session cashier = addUser(owner, "CASHIER");
        long water = createProduct(owner, "Water", "W1", "1.00", 10, "10");
        long bread = createProduct(owner, "Bread", "B1", "2.50", 5, "0");

        // Water x3 = 3.00 + 10% tax 0.30; bread 2.50 => total 5.80. Pay 2.00 card + 5.00 cash => change 1.20.
        JsonNode s = call(post("/api/sales"), cashier, sale(
                List.of(item(water, 2), item(bread, 1), item(water, 1)),
                List.of(pay("CARD", "2.00"), pay("CASH", "5.00"))), 201);
        assertThat(s.get("receiptNumber").asText()).isEqualTo("R-000001");
        assertThat(s.get("total").decimalValue()).isEqualByComparingTo("5.80");
        assertThat(s.get("taxTotal").decimalValue()).isEqualByComparingTo("0.30");
        assertThat(s.get("changeDue").decimalValue()).isEqualByComparingTo("1.20");
        assertThat(s.get("amountPaid").decimalValue()).isEqualByComparingTo("5.80");
        assertThat(s.get("items")).hasSize(2);
        assertThat(s.get("items").get(0).get("quantity").asInt()).isEqualTo(3);
        assertThat(s.get("payments").get(1).get("amount").decimalValue()).isEqualByComparingTo("3.80");

        assertThat(get("/api/products/" + water, owner).get("stockQuantity").asInt()).isEqualTo(7);
        assertThat(get("/api/products/" + bread, owner).get("stockQuantity").asInt()).isEqualTo(4);

        // Editing the product later does not rewrite the sale.
        call(put("/api/products/" + water), owner, Map.of("name", "Spring Water", "barcode", "W1",
                "sellingPrice", "9.99", "lowStockThreshold", 0, "taxRate", "10"), 200);
        JsonNode again = get("/api/sales/" + s.get("id").asLong(), owner);
        assertThat(again.get("items").get(0).get("productName").asText()).isEqualTo("Water");
        assertThat(again.get("items").get(0).get("unitPrice").decimalValue()).isEqualByComparingTo("1.00");

        JsonNode movements = get("/api/inventory/movements?productId=" + water, owner);
        assertThat(movements.get("content").get(0).get("type").asText()).isEqualTo("SALE");
        assertThat(movements.get("content").get(0).get("quantityChange").asInt()).isEqualTo(-3);
        assertThat(movements.get("content").get(0).get("receiptNumber").asText()).isEqualTo("R-000001");
    }

    @Test
    void repeatedSubmissionReturnsTheSameSale() throws Exception {
        Session owner = register();
        long water = createProduct(owner, "Water", "W1", "1.00", 10, "0");
        Map<String, Object> body = sale(List.of(item(water, 1)), List.of(pay("CASH", "1.00")));
        JsonNode first = call(post("/api/sales"), owner, body, 201);
        JsonNode second = call(post("/api/sales"), owner, body, 201);
        assertThat(second.get("id").asLong()).isEqualTo(first.get("id").asLong());
        assertThat(get("/api/products/" + water, owner).get("stockQuantity").asInt()).isEqualTo(9);
    }

    @Test
    void failedSaleLeavesNoPartialRecords() throws Exception {
        Session owner = register();
        long water = createProduct(owner, "Water", "W1", "1.00", 10, "0");
        long rare = createProduct(owner, "Rare", "R1", "5.00", 1, "0");

        JsonNode err = call(post("/api/sales"), owner, sale(List.of(item(water, 2), item(rare, 2)),
                List.of(pay("CASH", "20.00"))), 409);
        assertThat(err.get("code").asText()).isEqualTo("INSUFFICIENT_STOCK");
        call(post("/api/sales"), owner, sale(List.of(item(water, 2)), List.of(pay("CASH", "1.00"))), 400); // short
        call(post("/api/sales"), owner, sale(List.of(item(water, 1)), List.of(pay("CARD", "5.00"))), 400); // card overpay

        assertThat(get("/api/products/" + water, owner).get("stockQuantity").asInt()).isEqualTo(10);
        assertThat(get("/api/sales", owner).get("totalElements").asInt()).isZero();
        assertThat(get("/api/reports/summary", owner).get("paymentsByMethod").get(0).get("amount").decimalValue())
                .isEqualByComparingTo("0");
        // The next good sale still gets the first receipt number.
        JsonNode ok = call(post("/api/sales"), owner, sale(List.of(item(water, 1)), List.of(pay("CASH", "1.00"))), 201);
        assertThat(ok.get("receiptNumber").asText()).isEqualTo("R-000001");
    }

    @Test
    void negativeStockAllowedOnlyWhenOwnerEnablesIt() throws Exception {
        Session owner = register();
        long p = createProduct(owner, "Item", "I1", "1.00", 0, "0");
        call(post("/api/sales"), owner, sale(List.of(item(p, 1)), List.of(pay("CASH", "1.00"))), 409);
        JsonNode biz = get("/api/business", owner);
        Map<String, Object> settings = new java.util.HashMap<>(json.convertValue(biz, Map.class));
        settings.put("allowNegativeStock", true);
        call(put("/api/business"), owner, settings, 200);
        call(post("/api/sales"), owner, sale(List.of(item(p, 1)), List.of(pay("CASH", "1.00"))), 201);
        assertThat(get("/api/products/" + p, owner).get("stockQuantity").asInt()).isEqualTo(-1);
    }

    @Test
    void managerRefundsPartOfASaleWithOptionalRestock() throws Exception {
        Session owner = register();
        Session manager = addUser(owner, "MANAGER");
        Session cashier = addUser(owner, "CASHIER");
        long p = createProduct(owner, "Item", "I1", "3.33", 10, "0");
        JsonNode s = call(post("/api/sales"), cashier, sale(List.of(item(p, 3)), List.of(pay("CASH", "10.00"))), 201);
        long saleId = s.get("id").asLong();
        long lineId = s.get("items").get(0).get("id").asLong();

        // Cashiers cannot refund.
        call(post("/api/sales/" + saleId + "/refunds"), cashier, Map.of("reason", "x", "method", "CASH",
                "items", List.of(Map.of("saleItemId", lineId, "quantity", 1, "restock", true))), 403);

        JsonNode r1 = call(post("/api/sales/" + saleId + "/refunds"), manager, Map.of("reason", "Damaged",
                "method", "CASH", "items", List.of(Map.of("saleItemId", lineId, "quantity", 1, "restock", false))), 201);
        assertThat(r1.get("total").decimalValue()).isEqualByComparingTo("3.33");
        assertThat(get("/api/products/" + p, owner).get("stockQuantity").asInt()).isEqualTo(7);

        JsonNode r2 = call(post("/api/sales/" + saleId + "/refunds"), manager, Map.of("reason", "Changed mind",
                "method", "CASH", "items", List.of(Map.of("saleItemId", lineId, "quantity", 2, "restock", true))), 201);
        assertThat(r2.get("total").decimalValue()).isEqualByComparingTo("6.66");
        assertThat(get("/api/products/" + p, owner).get("stockQuantity").asInt()).isEqualTo(9);

        call(post("/api/sales/" + saleId + "/refunds"), manager, Map.of("reason", "Again", "method", "CASH",
                "items", List.of(Map.of("saleItemId", lineId, "quantity", 1, "restock", true))), 400);

        JsonNode detail = get("/api/sales/" + saleId, owner);
        assertThat(detail.get("status").asText()).isEqualTo("REFUNDED");
        assertThat(detail.get("refundedTotal").decimalValue()).isEqualByComparingTo("9.99");
        assertThat(detail.get("refunds")).hasSize(2);
        assertThat(detail.get("refunds").get(0).get("reason").asText()).isEqualTo("Damaged");
        assertThat(detail.get("refunds").get(0).get("userId").asLong()).isEqualTo(manager.userId());
    }

    @Test
    void reportsReconcileWithSalesPaymentsAndRefunds() throws Exception {
        Session owner = register();
        long a = createProduct(owner, "A", "A1", "10.00", 50, "16");
        long b = createProduct(owner, "B", "B1", "4.00", 50, "0");
        BigDecimal expectedTotal = BigDecimal.ZERO;
        for (int i = 1; i <= 3; i++) {
            JsonNode s = call(post("/api/sales"), owner, sale(List.of(item(a, i), item(b, 1)),
                    List.of(pay("MOBILE_MONEY", "4.00"), pay("CASH", "100.00"))), 201);
            expectedTotal = expectedTotal.add(s.get("total").decimalValue());
            if (i == 3) {
                call(post("/api/sales/" + s.get("id").asLong() + "/refunds"), owner, Map.of("reason", "Return",
                        "method", "CASH", "items", List.of(Map.of("saleItemId",
                                s.get("items").get(1).get("id").asLong(), "quantity", 1, "restock", true))), 201);
            }
        }
        JsonNode sum = get("/api/reports/summary", owner);
        assertThat(sum.get("salesCount").asInt()).isEqualTo(3);
        assertThat(sum.get("salesTotal").decimalValue()).isEqualByComparingTo(expectedTotal);
        BigDecimal payments = BigDecimal.ZERO;
        for (JsonNode m : sum.get("paymentsByMethod")) payments = payments.add(m.get("amount").decimalValue());
        assertThat(payments).isEqualByComparingTo(expectedTotal);
        assertThat(sum.get("refundTotal").decimalValue()).isEqualByComparingTo("4.00");
        assertThat(sum.get("netSales").decimalValue()).isEqualByComparingTo(expectedTotal.subtract(new BigDecimal("4.00")));

        JsonNode byProduct = get("/api/reports/sales-by-product", owner);
        JsonNode rowA = byProduct.get(0);
        assertThat(rowA.get("productName").asText()).isEqualTo("A");
        assertThat(rowA.get("quantitySold").asInt()).isEqualTo(6);
        JsonNode rowB = byProduct.get(1);
        assertThat(rowB.get("quantitySold").asInt()).isEqualTo(3);
        assertThat(rowB.get("quantityRefunded").asInt()).isEqualTo(1);
        // Stock: B sold 3, one restocked.
        assertThat(get("/api/products/" + b, owner).get("stockQuantity").asInt()).isEqualTo(48);

        String csv = mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders
                        .get("/api/reports/sales-by-product/csv").header("Authorization", "Bearer " + owner.token()))
                .andReturn().getResponse().getContentAsString();
        assertThat(csv).contains("Product,Barcode").contains("A,A1");
    }

    @Test
    void rolesAreEnforcedOnTheServer() throws Exception {
        Session owner = register();
        Session cashier = addUser(owner, "CASHIER");
        Session manager = addUser(owner, "MANAGER");
        long p = createProduct(owner, "Item", "I1", "1.00", 10, "0");

        call(post("/api/products"), cashier, Map.of("name", "x", "sellingPrice", "1", "lowStockThreshold", 0), 403);
        call(post("/api/inventory/adjust"), cashier, Map.of("productId", p, "quantityChange", 5, "reason", "x"), 403);
        call(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get("/api/reports/summary"), cashier, null, 403);
        call(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get("/api/users"), manager, null, 403);
        call(put("/api/business"), manager, Map.of(), 403);
        // Cashiers do not see cost prices, and see only their own sales.
        assertThat(get("/api/products/" + p, cashier).has("costPrice")).isFalse();
        JsonNode ownerSale = call(post("/api/sales"), owner, sale(List.of(item(p, 1)), List.of(pay("CASH", "1"))), 201);
        call(post("/api/sales"), cashier, sale(List.of(item(p, 1)), List.of(pay("CASH", "1"))), 201);
        assertThat(get("/api/sales", cashier).get("totalElements").asInt()).isEqualTo(1);
        call(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get("/api/sales/" + ownerSale.get("id").asLong()),
                cashier, null, 404);
        // Adjustments need a reason and are recorded.
        call(post("/api/inventory/adjust"), manager, Map.of("productId", p, "quantityChange", -1, "reason", " "), 400);
        call(post("/api/inventory/adjust"), manager, Map.of("productId", p, "quantityChange", -1, "reason", "Broken"), 201);
        assertThat(get("/api/products/" + p, owner).get("stockQuantity").asInt()).isEqualTo(7);
    }

    @Test
    void businessesCannotSeeEachOthersData() throws Exception {
        Session a = register();
        Session b = register();
        long p = createProduct(a, "Secret", "S1", "1.00", 5, "0");
        call(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get("/api/products/" + p), b, null, 404);
        call(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get("/api/products/barcode/S1"), b, null, 404);
        // The same barcode can exist in another business.
        createProduct(b, "Theirs", "S1", "2.00", 1, "0");
        call(post("/api/sales"), b, sale(List.of(item(p, 1)), List.of(pay("CASH", "1"))), 400);
        assertThat(get("/api/products/" + p, a).get("stockQuantity").asInt()).isEqualTo(5);
    }
}
