package com.bms;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.util.Map;
import java.util.UUID;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

/**
 * Helpers for API tests. Each test registers its own business, so tests are isolated without wiping the database
 * and also exercise per-business data separation.
 */
public abstract class ApiTestSupport {
    @Autowired protected MockMvc mvc;
    @Autowired protected ObjectMapper json;

    protected record Session(String token, long businessId, long userId) {}

    protected Session register() throws Exception {
        String email = "owner-" + UUID.randomUUID() + "@test.local";
        JsonNode res = call(post("/api/auth/register"), null, Map.of(
                "businessName", "Test Shop", "currency", "USD", "timezone", "UTC",
                "ownerName", "Test Owner", "email", email, "password", "Password1!"), 201);
        return new Session(res.get("token").asText(), res.get("business").get("id").asLong(),
                res.get("user").get("id").asLong());
    }

    protected Session addUser(Session owner, String role) throws Exception {
        String email = role.toLowerCase() + "-" + UUID.randomUUID() + "@test.local";
        call(post("/api/users"), owner, Map.of("fullName", role + " User", "email", email, "role", role,
                "password", "Password1!"), 201);
        JsonNode res = call(post("/api/auth/login"), null, Map.of("email", email, "password", "Password1!"), 200);
        return new Session(res.get("token").asText(), owner.businessId(), res.get("user").get("id").asLong());
    }

    protected JsonNode call(MockHttpServletRequestBuilder req, Session as, Object body, int expectedStatus) throws Exception {
        if (as != null) req.header("Authorization", "Bearer " + as.token());
        if (body != null) req.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body));
        MvcResult result = mvc.perform(req).andReturn();
        String content = result.getResponse().getContentAsString();
        if (result.getResponse().getStatus() != expectedStatus) {
            throw new AssertionError("Expected " + expectedStatus + " but got " + result.getResponse().getStatus()
                    + ": " + content);
        }
        return content.isEmpty() ? null : json.readTree(content);
    }

    protected static MockHttpServletRequestBuilder get(String url) {
        return org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get(url);
    }

    protected JsonNode get(String url, Session as) throws Exception {
        return call(get(url), as, null, 200);
    }

    protected long createProduct(Session as, String name, String barcode, String price, int stock, String tax) throws Exception {
        Map<String, Object> body = new java.util.HashMap<>();
        body.put("name", name);
        body.put("barcode", barcode);
        body.put("sellingPrice", price);
        body.put("costPrice", "1.00");
        body.put("initialStock", stock);
        body.put("lowStockThreshold", 2);
        body.put("taxRate", tax);
        return call(post("/api/products"), as, body, 201).get("id").asLong();
    }
}
