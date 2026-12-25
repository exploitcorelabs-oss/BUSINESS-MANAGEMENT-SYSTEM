package com.bms.product;

import com.bms.accounting.PostingService;
import com.bms.accounting.SystemAccount;
import com.bms.audit.AuditService;
import com.bms.branch.BranchContext;
import com.bms.business.BusinessService;
import com.bms.common.ApiException;
import com.bms.common.Db;
import com.bms.common.DetailedApiException;
import com.bms.inventory.InventoryService;
import com.bms.inventory.MovementType;
import com.bms.security.AuthUser;
import com.bms.security.CurrentUser;
import com.bms.security.Permission;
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
    private final BranchContext branches;
    private final PostingService postings;
    private final ProductViews views;
    private final Db db;

    public ProductService(ProductRepository products, InventoryService inventory, BusinessService businesses,
                          AuditService audit, BranchContext branches, PostingService postings, ProductViews views, Db db) {
        this.branches = branches;
        this.postings = postings;
        this.views = views;
        this.db = db;
        this.products = products;
        this.inventory = inventory;
        this.businesses = businesses;
        this.audit = audit;
    }

    @Transactional(readOnly = true)
    public Page<Product> search(String q, String category, String status, boolean lowStock, Long familyId, Pageable pageable) {
        Boolean active = switch (status == null ? "active" : status) {
            case "archived" -> false;
            case "all" -> null;
            default -> true;
        };
        String trimmed = q == null || q.isBlank() ? null : q.trim();
        String like = trimmed == null ? null : "%" + escapeLike(trimmed.toLowerCase(Locale.ROOT)) + "%";
        return products.search(CurrentUser.businessId(), like, trimmed, blankToNull(category), active, lowStock, familyId, pageable);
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
        p.setCostPrice(req.costPrice());
        apply(p, req, barcode);
        if (p.getTaxRate() == null) p.setTaxRate(businesses.get(me.businessId()).getDefaultTaxRate());
        p.setStockQuantity(0);
        p.setActive(true);
        products.saveAndFlush(p);
        audit.record("PRODUCT_CREATED", "PRODUCT", p.getId(), describe(p));
        int initial = req.initialStock() == null || !p.isTrackStock() ? 0 : req.initialStock();
        if (initial > 0) {
            Long movement = inventory.applyMovement(p, branches.current(), initial, MovementType.INITIAL,
                    InventoryService.Source.of("Opening stock")).movement().getId();
            postings.movement(movement, SystemAccount.OPENING_EQUITY, null);
        }
        return p;
    }

    @Transactional
    public List<Product> createVariants(ProductDtos.VariantsRequest req) {
        String name = req.name().trim();
        long family = db.insert("insert into product_families (business_id, name) values (:bid, :name)",
                Db.p("bid", CurrentUser.businessId(), "name", name));
        List<Product> created = new ArrayList<>();
        for (ProductDtos.VariantLine v : req.variants()) {
            Product p = create(new ProductDtos.ProductRequest(name + " - " + v.label().trim(), v.barcode(), req.category(),
                    v.sellingPrice(), v.costPrice(), v.initialStock(), req.lowStockThreshold(), req.taxRate(), null, v.sku(),
                    req.unit(), null, true, false));
            p.setFamilyId(family);
            p.setVariantLabel(v.label().trim());
            created.add(p);
        }
        products.flush();
        return created;
    }

    @Transactional
    public int importAll(ProductDtos.ImportRequest req) {
        for (int i = 0; i < req.products().size(); i++) {
            try {
                create(req.products().get(i));
            } catch (ApiException e) {
                String row = String.valueOf(i + 1), name = req.products().get(i).name();
                throw ApiException.badRequest("IMPORT_ROW", "Product " + row + " (" + name + "): " + e.getMessage()
                        + ". Nothing was imported.").withArgs(row, name);
            }
        }
        return req.products().size();
    }

    @Transactional(readOnly = true)
    public List<Map<String, Object>> stockByBranch(Long id) {
        return db.rows("""
                select b.id as branch_id, b.name as branch_name, b.type, coalesce(s.quantity, 0) as quantity
                from branches b left join branch_stock s on s.branch_id = b.id and s.product_id = :id
                where b.business_id = :bid and (b.active or s.quantity <> 0) order by b.is_default desc, b.name
                """, Db.p("id", get(id).getId(), "bid", CurrentUser.businessId()));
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
        if (p.isTrackStock() && Boolean.FALSE.equals(req.trackStock()) && p.getStockQuantity() != 0) {
            throw ApiException.badRequest("HAS_STOCK", "Bring the stock to zero before turning this product into a service");
        }
        apply(p, req, barcode);
        // Editors who cannot see costs send none, so theirs must not wipe the saved one.
        if (me.can(Permission.COSTS_VIEW)) inventory.changeCost(p, req.costPrice());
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
        p.setLowStockThreshold(req.lowStockThreshold());
        if (req.taxRate() != null) p.setTaxRate(req.taxRate());
        String sku = blankToNull(req.sku());
        if (sku != null) {
            products.findBySku(p.getBusinessId(), sku).filter(o -> !o.getId().equals(p.getId())).ifPresent(o -> {
                throw ApiException.conflict("SKU_EXISTS", "The SKU " + sku + " already belongs to \"" + o.getName() + "\"")
                        .withArgs(sku, o.getName());
            });
        }
        p.setSku(sku);
        p.setUnit(blankToNull(req.unit()) == null ? "pcs" : req.unit().trim());
        p.setDescription(blankToNull(req.description()));
        if (req.trackStock() != null) p.setTrackStock(req.trackStock());
        if (req.trackBatches() != null) p.setTrackBatches(req.trackBatches());
        if (!p.isTrackStock()) p.setTrackBatches(false);
    }

    private void ensureBarcodeFree(Long businessId, String barcode, Long selfId) {
        if (barcode == null) return;
        products.findByBusinessIdAndBarcode(businessId, barcode)
                .filter(existing -> !existing.getId().equals(selfId))
                .ifPresent(existing -> {
                    throw new DetailedApiException(HttpStatus.CONFLICT, "BARCODE_EXISTS",
                            "Barcode " + barcode + " is already registered to \"" + existing.getName() + "\"",
                            Map.of("product", views.one(existing)))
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
        m.put("sku", p.getSku());
        m.put("trackStock", p.isTrackStock());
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
