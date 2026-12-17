package com.bms;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class LanguageTest extends ApiTestSupport {

    @Test
    void userLanguageIsSavedAndReturnedOnSignIn() throws Exception {
        Session owner = register();
        assertThat(get("/api/auth/me", owner).get("user").has("language")).isFalse();

        JsonNode user = call(put("/api/auth/me/language"), owner, Map.of("language", "sw"), 200);
        assertThat(user.get("language").asText()).isEqualTo("sw");
        assertThat(get("/api/auth/me", owner).get("user").get("language").asText()).isEqualTo("sw");

        call(put("/api/auth/me/language"), owner, Map.of("language", "fr"), 400);
    }

    @Test
    void registrationCanSetTheOwnersLanguage() throws Exception {
        JsonNode res = call(post("/api/auth/register"), null, Map.of(
                "businessName", "Duka", "currency", "TZS", "timezone", "Africa/Dar_es_Salaam",
                "ownerName", "Mmiliki", "email", "sw-" + UUID.randomUUID() + "@test.local",
                "password", "Password1!", "language", "sw"), 201);
        assertThat(res.get("user").get("language").asText()).isEqualTo("sw");
    }

    @Test
    void errorsFollowTheAcceptLanguageHeader() throws Exception {
        Session owner = register();
        long id = createProduct(owner, "Maji", "M1", "1.00", 1, "0");
        Map<String, Object> sale = Map.of("clientRequestId", UUID.randomUUID().toString(),
                "items", List.of(Map.of("productId", id, "quantity", 3)),
                "payments", List.of(Map.of("method", "CASH", "amount", "3.00")));

        JsonNode en = call(post("/api/sales").header("Accept-Language", "en"), owner, sale, 409);
        assertThat(en.get("message").asText()).isEqualTo("Not enough stock for \"Maji\": 1 available, 3 requested");

        JsonNode sw = call(post("/api/sales").header("Accept-Language", "sw"), owner, sale, 409);
        assertThat(sw.get("code").asText()).isEqualTo("INSUFFICIENT_STOCK");
        assertThat(sw.get("message").asText()).isEqualTo("Hakuna bidhaa za kutosha stoo kwa \"Maji\": zipo 1, zimeombwa 3");

        JsonNode missing = call(org.springframework.test.web.servlet.request.MockMvcRequestBuilders
                .get("/api/sales/999999999").header("Accept-Language", "sw"), owner, null, 404);
        assertThat(missing.get("message").asText()).isEqualTo("Mauzo hayakupatikana");

        JsonNode invalid = call(post("/api/auth/register").header("Accept-Language", "sw-TZ"), null, Map.of(
                "businessName", "", "currency", "TZS", "timezone", "UTC", "ownerName", "A",
                "email", "x@test.local", "password", "short"), 400);
        JsonNode fields = invalid.get("fieldErrors");
        assertThat(fields.findValuesAsText("message")).contains("lazima iwe herufi 8 hadi 72", "lazima ijazwe");
    }
}
