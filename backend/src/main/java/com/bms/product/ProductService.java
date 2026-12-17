package com.bms.product;

import com.bms.audit.AuditService;
import com.bms.business.BusinessService;
import com.bms.common.ApiException;
import com.bms.common.DetailedApiException;
import com.bms.inventory.InventoryService;
import com.bms.inventory.MovementType;
import com.bms.security.AuthUser;
import com.bms.security.CurrentUser;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.orm.ObjectOptimisticLockingFailureException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.*;

@Service
public class ProductService {
    private final ProductRepository products;
    private final InventoryService inventory;
    private final BusinessService businesses;
    private final AuditService audit;

    public ProductService(ProductRepository products, InventoryService inventory, BusinessService businesses,
                          AuditService audit) {
        this.products = products;
        this.inventory = inventory;
        this.businesses = businesses;
        this.audit = audit;
    }

    @Transactional(readOnly = true)
    public Page<Product> search(String q, String category, String status, boolean lowStock, Pageable pageable) {
        Boolean active = switch (status == null ? "active" : status) {
            case "archived" -> false;
            case "all" -> null;
            default -> true;
        };
        String trimmed = q == null || q.isBlank() ? null : q.trim();
        String like = trimmed == null ? null : "%" + escapeLike(trimmed.toLowerCase(Locale.ROOT)) + "%";
        return products.search(CurrentUser.businessId(), like, trimmed, blankToNull(category), active, lowStock, pageable);
    }

    @Transactional(readOnly = true)
    public Product get(Long id) {
        return products.findByIdAndBusinessId(id, CurrentUser.businessId())
                .orElseThrow(() -> ApiException.notFound("Product"));
    }

    @Transactional(readOnly = true)
    public Product byBarcode(String barcode) {
        String code = normalizeBarcode(barcode);
        if (code == null) throw ApiException.badRequest("BARCODE_REQUIRED", "Enter or scan a barcode");
        return products.findByBusinessIdAndBarcode(CurrentUser.businessId(), code)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "UNKNOWN_BARCODE",
                        "No product has the barcode " + code).withArgs(code));
    }

    @Transactional(readOnly = true)
    public List<String> categories() {
        return products.categories(CurrentUser.businessId());
    }

    @Transactional
    public Product create(ProductDtos.ProductRequest req) {
        AuthUser me = CurrentUser.get();
        String barcode = normalizeBarcode(req.barcode());
        ensureBarcodeFree(me.businessId(), barcode, null);
        Product p = new Product();
        p.setBusinessId(me.businessId());
        apply(p, req, barcode);
        if (p.getTaxRate() == null) p.setTaxRate(businesses.get(me.businessId()).getDefaultTaxRate());
        p.setStockQuantity(0);
        p.setActive(true);
        products.saveAndFlush(p);
        audit.record("PRODUCT_CREATED", "PRODUCT", p.getId(), describe(p));
        int initial = req.initialStock() == null ? 0 : req.initialStock();
        if (initial > 0) {
            inventory.applyMovement(p, initial, MovementType.INITIAL, "Opening stock", null, null);
        }
        return p;
    }

    @Transactional
    public Product update(Long id, ProductDtos.ProductRequest req) {
        AuthUser me = CurrentUser.get();
        Product p = products.findByIdAndBusinessId(id, me.businessId()).orElseThrow(() -> ApiException.notFound("Product"));
        if (req.version() != null && req.version() != p.getVersion()) {
            throw new ObjectOptimisticLockingFailureException(Product.class, id);
        }
        String barcode = normalizeBarcode(req.barcode());
        ensureBarcodeFree(me.businessId(), barcode, p.getId());
        Map<String, Object> before = describe(p);
        apply(p, req, barcode);
        Map<String, Object> after = describe(p);
        Map<String, Object> changes = diff(before, after);
        if (!changes.isEmpty()) audit.record("PRODUCT_UPDATED", "PRODUCT", p.getId(), changes);
        return p;
    }

    @Transactional
    public Product setActive(Long id, boolean active) {
        Product p = products.findByIdAndBusinessId(id, CurrentUser.businessId())
                .orElseThrow(() -> ApiException.notFound("Product"));
        if (p.isActive() != active) {
            p.setActive(active);
            audit.record(active ? "PRODUCT_RESTORED" : "PRODUCT_ARCHIVED", "PRODUCT", p.getId(), Map.of("name", p.getName()));
        }
        return p;
    }

    private void apply(Product p, ProductDtos.ProductRequest req, String barcode) {
        p.setName(req.name().trim());
        p.setBarcode(barcode);
        p.setCategory(blankToNull(req.category()));
        p.setSellingPrice(req.sellingPrice());
        p.setCostPrice(req.costPrice());
        p.setLowStockThreshold(req.lowStockThreshold());
        if (req.taxRate() != null) p.setTaxRate(req.taxRate());
    }

    private void ensureBarcodeFree(Long businessId, String barcode, Long selfId) {
        if (barcode == null) return;
        products.findByBusinessIdAndBarcode(businessId, barcode)
                .filter(existing -> !existing.getId().equals(selfId))
                .ifPresent(existing -> {
                    throw new DetailedApiException(HttpStatus.CONFLICT, "BARCODE_EXISTS",
                            "Barcode " + barcode + " is already registered to \"" + existing.getName() + "\"",
                            Map.of("product", ProductDtos.ProductResponse.from(existing, CurrentUser.get().isManagerOrOwner())))
                            .withArgs(barcode, existing.getName());
                });
    }

    public static String normalizeBarcode(String barcode) {
        if (barcode == null) return null;
        String trimmed = barcode.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    private static Map<String, Object> describe(Product p) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("name", p.getName());
        m.put("barcode", p.getBarcode());
        m.put("category", p.getCategory());
        m.put("sellingPrice", p.getSellingPrice());
        m.put("costPrice", p.getCostPrice());
        m.put("lowStockThreshold", p.getLowStockThreshold());
        m.put("taxRate", p.getTaxRate());
        return m;
    }

    private static Map<String, Object> diff(Map<String, Object> before, Map<String, Object> after) {
        Map<String, Object> changes = new LinkedHashMap<>();
        for (String key : after.keySet()) {
            Object a = before.get(key), b = after.get(key);
            boolean same = a instanceof java.math.BigDecimal x && b instanceof java.math.BigDecimal y
                    ? x.compareTo(y) == 0 : Objects.equals(a, b);
            if (!same) {
                Map<String, Object> change = new HashMap<>();
                change.put("from", a);
                change.put("to", b);
                changes.put(key, change);
            }
        }
        return changes;
    }

    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }

    private static String escapeLike(String s) {
        return s.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
    }
}
