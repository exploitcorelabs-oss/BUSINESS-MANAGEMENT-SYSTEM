package com.bms.business;

import com.bms.audit.AuditService;
import com.bms.common.ApiException;
import com.bms.security.CurrentUser;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.DateTimeException;
import java.time.ZoneId;
import java.util.Currency;
import java.util.LinkedHashMap;
import java.util.Map;

@Service
public class BusinessService {
    private final BusinessRepository businesses;
    private final AuditService audit;

    public BusinessService(BusinessRepository businesses, AuditService audit) {
        this.businesses = businesses;
        this.audit = audit;
    }

    @Transactional(readOnly = true)
    public Business current() {
        return get(CurrentUser.businessId());
    }

    @Transactional(readOnly = true)
    public Business get(Long id) {
        return businesses.findById(id).orElseThrow(() -> ApiException.notFound("Business"));
    }

    public ZoneId zone(Long businessId) {
        return ZoneId.of(get(businessId).getTimezone());
    }

    public static void validateCurrencyAndZone(String currency, String timezone) {
        try {
            Currency.getInstance(currency);
        } catch (IllegalArgumentException e) {
            throw ApiException.badRequest("INVALID_CURRENCY", "Unknown currency code " + currency).withArgs(currency);
        }
        try {
            ZoneId.of(timezone);
        } catch (DateTimeException e) {
            throw ApiException.badRequest("INVALID_TIMEZONE", "Unknown timezone " + timezone).withArgs(timezone);
        }
    }

    @Transactional
    public Business update(BusinessDtos.UpdateBusinessRequest req) {
        validateCurrencyAndZone(req.currency(), req.timezone());
        Business b = businesses.findById(CurrentUser.businessId()).orElseThrow(() -> ApiException.notFound("Business"));
        Map<String, Object> before = snapshot(b);
        b.setName(req.name().trim());
        b.setCurrency(req.currency());
        b.setTimezone(req.timezone());
        b.setPricesIncludeTax(req.pricesIncludeTax());
        b.setDefaultTaxRate(req.defaultTaxRate());
        b.setTaxLabel(req.taxLabel().trim());
        b.setTaxNumber(blankToNull(req.taxNumber()));
        b.setAllowNegativeStock(req.allowNegativeStock());
        b.setDiscountsEnabled(req.discountsEnabled());
        b.setReceiptPrefix(req.receiptPrefix().trim().toUpperCase());
        b.setAddress(blankToNull(req.address()));
        b.setPhone(blankToNull(req.phone()));
        b.setReceiptFooter(blankToNull(req.receiptFooter()));
        b.setRequireOpenShift(req.requireOpenShift());
        audit.record("BUSINESS_SETTINGS_UPDATED", "BUSINESS", b.getId(), Map.of("before", before, "after", snapshot(b)));
        return b;
    }

    private static Map<String, Object> snapshot(Business b) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("name", b.getName());
        m.put("currency", b.getCurrency());
        m.put("timezone", b.getTimezone());
        m.put("pricesIncludeTax", b.isPricesIncludeTax());
        m.put("defaultTaxRate", b.getDefaultTaxRate());
        m.put("allowNegativeStock", b.isAllowNegativeStock());
        m.put("discountsEnabled", b.isDiscountsEnabled());
        m.put("receiptPrefix", b.getReceiptPrefix());
        m.put("requireOpenShift", b.isRequireOpenShift());
        return m;
    }

    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }
}
