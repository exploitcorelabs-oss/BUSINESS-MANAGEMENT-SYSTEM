package com.bms.inventory;

import com.bms.audit.AuditService;
import com.bms.business.Business;
import com.bms.business.BusinessService;
import com.bms.common.ApiException;
import com.bms.common.DateRange;
import com.bms.product.Product;
import com.bms.product.ProductRepository;
import com.bms.security.AuthUser;
import com.bms.security.CurrentUser;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@Service
public class InventoryService {
    private final ProductRepository products;
    private final StockMovementRepository movements;
    private final BusinessService businesses;
    private final AuditService audit;

    public InventoryService(ProductRepository products, StockMovementRepository movements,
                            BusinessService businesses, AuditService audit) {
        this.products = products;
        this.movements = movements;
        this.businesses = businesses;
        this.audit = audit;
    }

    /**
     * Changes a product's stock and records the movement. The product must already be locked or newly created
     * in the current transaction.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public StockMovement applyMovement(Product product, int change, MovementType type, String reason,
                                       Long saleId, Long refundId) {
        AuthUser me = CurrentUser.get();
        int after = product.getStockQuantity() + change;
        if (after < 0 && change < 0) {
            Business b = businesses.get(me.businessId());
            if (!b.isAllowNegativeStock()) {
                throw ApiException.conflict("INSUFFICIENT_STOCK", "Not enough stock for \"" + product.getName()
                        + "\": " + product.getStockQuantity() + " available, " + (-change) + " requested")
                        .withArgs(product.getName(), String.valueOf(product.getStockQuantity()), String.valueOf(-change));
            }
        }
        product.setStockQuantity(after);
        StockMovement m = new StockMovement();
        m.setBusinessId(me.businessId());
        m.setProductId(product.getId());
        m.setQuantityChange(change);
        m.setQuantityAfter(after);
        m.setType(type);
        m.setReason(reason);
        m.setUserId(me.userId());
        m.setSaleId(saleId);
        m.setRefundId(refundId);
        return movements.save(m);
    }

    @Transactional
    public StockMovement receive(InventoryDtos.ReceiveRequest req) {
        Product p = lock(req.productId());
        StockMovement m = applyMovement(p, req.quantity(), MovementType.RECEIVE, req.reason().trim(), null, null);
        audit.record("STOCK_RECEIVED", "PRODUCT", p.getId(), details(p, m));
        return m;
    }

    @Transactional
    public StockMovement adjust(InventoryDtos.AdjustRequest req) {
        if (req.quantityChange() == 0) {
            throw ApiException.badRequest("ZERO_ADJUSTMENT", "The adjustment must change the stock");
        }
        Product p = lock(req.productId());
        StockMovement m = applyMovement(p, req.quantityChange(), MovementType.ADJUSTMENT, req.reason().trim(), null, null);
        audit.record("STOCK_ADJUSTED", "PRODUCT", p.getId(), details(p, m));
        return m;
    }

    @Transactional(readOnly = true)
    public Page<StockMovement> search(Long productId, MovementType type, LocalDate from, LocalDate to, Pageable pageable) {
        Long bid = CurrentUser.businessId();
        DateRange range = DateRange.of(from, to, businesses.zone(bid));
        return movements.search(bid, productId, type, range.fromOrMin(), range.toOrMax(), pageable);
    }

    private Product lock(Long productId) {
        List<Product> locked = products.lockAll(CurrentUser.businessId(), List.of(productId));
        if (locked.isEmpty()) throw ApiException.notFound("Product");
        return locked.get(0);
    }

    private static Map<String, Object> details(Product p, StockMovement m) {
        Map<String, Object> d = new LinkedHashMap<>();
        d.put("product", p.getName());
        d.put("change", m.getQuantityChange());
        d.put("after", m.getQuantityAfter());
        d.put("reason", m.getReason());
        return d;
    }
}
