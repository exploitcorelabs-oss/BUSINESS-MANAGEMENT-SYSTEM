package com.bms.inventory;

import com.bms.accounting.PostingService;
import com.bms.accounting.SystemAccount;
import com.bms.audit.AuditService;
import com.bms.branch.BranchContext;
import com.bms.business.BusinessService;
import com.bms.common.ApiException;
import com.bms.common.DateRange;
import com.bms.common.Db;
import com.bms.common.Money;
import com.bms.product.Product;
import com.bms.product.ProductRepository;
import com.bms.security.AuthUser;
import com.bms.security.CurrentUser;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;

/**
 * The only place stock changes. A product's total, its quantity in the branch, its batches and the movement record
 * always change together.
 */
@Service
public class InventoryService {
    private final ProductRepository products;
    private final StockMovementRepository movements;
    private final BusinessService businesses;
    private final AuditService audit;
    private final BranchContext branches;
    private final PostingService postings;
    private final Db db;

    public InventoryService(ProductRepository products, StockMovementRepository movements, BusinessService businesses,
                            AuditService audit, BranchContext branches, PostingService postings, Db db) {
        this.products = products;
        this.movements = movements;
        this.businesses = businesses;
        this.audit = audit;
        this.branches = branches;
        this.postings = postings;
        this.db = db;
    }

    /** Part of a batch that arrived or left. number is null for stock that is not in a batch. */
    public record Batch(String number, LocalDate expiryDate, int quantity) {}

    /** What a movement belongs to. batchId takes stock out of one batch instead of the one that expires first. */
    public record Source(String reason, Long saleId, Long refundId, Long batchId) {
        public static Source of(String reason) { return new Source(reason, null, null, null); }
    }

    public record Applied(StockMovement movement, List<Batch> batches) {}

    /**
     * Changes a product's stock in a branch and records the movement. The product must already be locked or newly
     * created in the current transaction. The caller posts the change to the ledger.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public Applied applyMovement(Product product, Long branchId, int change, MovementType type, Source source) {
        AuthUser me = CurrentUser.get();
        if (!product.isTrackStock()) {
            throw ApiException.badRequest("NOT_STOCKED", "\"" + product.getName() + "\" is a service, so it has no stock")
                    .withArgs(product.getName());
        }
        int before = (int) db.count("select coalesce(sum(quantity), 0) from branch_stock where branch_id = :branch and product_id = :product",
                Db.p("branch", branchId, "product", product.getId()));
        int after = before + change;
        boolean mayGoNegative = type == MovementType.SALE || type == MovementType.ADJUSTMENT;
        if (after < 0 && change < 0 && !(mayGoNegative && businesses.get(me.businessId()).isAllowNegativeStock())) {
            throw ApiException.conflict("INSUFFICIENT_STOCK", "Not enough stock for \"" + product.getName()
                    + "\": " + before + " available, " + (-change) + " requested")
                    .withArgs(product.getName(), String.valueOf(before), String.valueOf(-change));
        }
        db.update("""
                insert into branch_stock (branch_id, product_id, quantity) values (:branch, :product, :change)
                on conflict (branch_id, product_id) do update set quantity = branch_stock.quantity + :change
                """, Db.p("branch", branchId, "product", product.getId(), "change", change));
        product.setStockQuantity(product.getStockQuantity() + change);
        List<Batch> taken = change < 0 ? takeBatches(product.getId(), branchId, -change, source.batchId()) : List.of();

        StockMovement m = new StockMovement();
        m.setBusinessId(me.businessId());
        m.setProductId(product.getId());
        m.setBranchId(branchId);
        m.setQuantityChange(change);
        m.setQuantityAfter(after);
        m.setUnitCost(Money.nz(product.getCostPrice()));
        m.setType(type);
        m.setReason(source.reason());
        m.setUserId(me.userId());
        m.setSaleId(source.saleId());
        m.setRefundId(source.refundId());
        return new Applied(movements.save(m), taken);
    }

    /** Uses up batches, the one that expires first going first. Stock that is in no batch goes last. */
    private List<Batch> takeBatches(Long productId, Long branchId, int quantity, Long batchId) {
        List<Batch> taken = new ArrayList<>();
        int left = quantity;
        for (Map<String, Object> b : db.rows("""
                select id, batch_number, expiry_date, quantity_remaining from stock_batches
                where branch_id = :branch and product_id = :product and quantity_remaining > 0
                  and (cast(:batch as bigint) is null or id = :batch)
                order by expiry_date nulls last, id
                """, Db.p("branch", branchId, "product", productId, "batch", batchId))) {
            if (left == 0) break;
            int take = Math.min(left, ((Number) b.get("quantityRemaining")).intValue());
            db.update("update stock_batches set quantity_remaining = quantity_remaining - :take where id = :id",
                    Db.p("take", take, "id", b.get("id")));
            taken.add(new Batch((String) b.get("batchNumber"), (LocalDate) b.get("expiryDate"), take));
            left -= take;
        }
        return taken;
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public void addBatch(Long productId, Long branchId, Batch batch) {
        if (batch.number() == null && batch.expiryDate() == null) return;
        db.update("""
                insert into stock_batches (business_id, branch_id, product_id, batch_number, expiry_date, quantity_received, quantity_remaining)
                values (:bid, :branch, :product, :number, :expiry, :quantity, :quantity)
                """, Db.p("bid", CurrentUser.businessId(), "branch", branchId, "product", productId,
                "number", batch.number() == null ? "-" : batch.number(), "expiry", batch.expiryDate(), "quantity", batch.quantity()));
    }

    /** Stock that came in without a purchase order. */
    @Transactional
    public StockMovement receive(InventoryDtos.ReceiveRequest req) {
        Product p = lock(req.productId());
        Long branch = branches.current();
        StockMovement m = applyMovement(p, branch, req.quantity(), MovementType.RECEIVE, Source.of(req.reason().trim())).movement();
        addBatch(p.getId(), branch, new Batch(Db.blank(req.batchNumber()), req.expiryDate(), req.quantity()));
        postings.movement(m.getId(), SystemAccount.GOODS_NOT_BILLED, null);
        audit.record("STOCK_RECEIVED", "PRODUCT", p.getId(), details(p, m));
        return m;
    }

    @Transactional
    public StockMovement adjust(InventoryDtos.AdjustRequest req) {
        if (req.quantityChange() == 0) {
            throw ApiException.badRequest("ZERO_ADJUSTMENT", "The adjustment must change the stock");
        }
        Product p = lock(req.productId());
        return adjust(p, branches.current(), req.quantityChange(), new Source(req.reason().trim(), null, null, null));
    }

    private StockMovement adjust(Product p, Long branch, int change, Source source) {
        StockMovement m = applyMovement(p, branch, change, MovementType.ADJUSTMENT, source).movement();
        postings.movement(m.getId(), SystemAccount.STOCK_ADJUSTMENTS, null);
        audit.record("STOCK_ADJUSTED", "PRODUCT", p.getId(), details(p, m));
        return m;
    }

    /** Sets stock to what was counted. Lines that already agree are skipped. Returns how many products changed. */
    @Transactional
    public int count(InventoryDtos.CountRequest req) {
        Long branch = branches.current();
        Map<Long, Integer> counted = new LinkedHashMap<>();
        req.items().forEach(i -> counted.put(i.productId(), i.counted()));
        int changed = 0;
        List<Product> found = products.lockAll(CurrentUser.businessId(), counted.keySet());
        if (found.size() != counted.size()) throw ApiException.notFound("Product");
        for (Product p : found) {
            int now = (int) db.count("select coalesce(sum(quantity), 0) from branch_stock where branch_id = :branch and product_id = :product",
                    Db.p("branch", branch, "product", p.getId()));
            int change = counted.get(p.getId()) - now;
            if (change == 0) continue;
            adjust(p, branch, change, Source.of(req.reason().trim()));
            changed++;
        }
        return changed;
    }

    /** Batches with stock left, those that expire first at the top. */
    @Transactional(readOnly = true)
    public List<Map<String, Object>> batches(Long productId, Integer withinDays) {
        LocalDate today = LocalDate.now(businesses.zone(CurrentUser.businessId()));
        return db.rows("""
                select b.id, b.product_id, p.name as product_name, p.unit, b.branch_id, br.name as branch_name, b.batch_number,
                       b.expiry_date, b.quantity_received, b.quantity_remaining, b.created_at,
                       b.expiry_date - cast(:today as date) as days_left,
                       b.quantity_remaining * coalesce(p.cost_price, 0) as value
                from stock_batches b join products p on p.id = b.product_id join branches br on br.id = b.branch_id
                where b.business_id = :bid and b.quantity_remaining > 0
                  and (cast(:branch as bigint) is null or b.branch_id = :branch)
                  and (cast(:product as bigint) is null or b.product_id = :product)
                  and (cast(:until as date) is null or b.expiry_date <= :until)
                order by b.expiry_date nulls last, p.name limit 500
                """, Db.p("bid", CurrentUser.businessId(), "branch", branches.filter(), "product", productId, "today", today,
                "until", withinDays == null ? null : today.plusDays(withinDays)));
    }

    /** Takes what is left of a batch out of stock, for example because it expired. */
    @Transactional
    public StockMovement writeOffBatch(Long batchId, String reason) {
        Map<String, Object> b = db.one("select product_id, branch_id from stock_batches where id = :id and business_id = :bid",
                Db.p("id", batchId, "bid", CurrentUser.businessId()), () -> ApiException.notFound("Batch"));
        Long branch = branches.require(Db.id(b, "branchId"));
        Product p = lock(Db.id(b, "productId"));
        int left = (int) db.count("select quantity_remaining from stock_batches where id = :id", Db.p("id", batchId));
        if (left == 0) throw ApiException.conflict("BATCH_EMPTY", "Nothing is left of this batch");
        return adjust(p, branch, -left, new Source(reason.trim(), null, null, batchId));
    }

    /** Sets a product's cost price and revalues its stock on hand. */
    @Transactional(propagation = Propagation.MANDATORY)
    public void changeCost(Product p, BigDecimal cost) {
        BigDecimal before = p.getCostPrice();
        p.setCostPrice(cost);
        if (Money.nz(before).compareTo(Money.nz(cost)) != 0) {
            postings.costChange(p.getBusinessId(), CurrentUser.get().userId(), p.getId(), p.getName(), before, cost);
        }
    }

    @Transactional(readOnly = true)
    public Page<StockMovement> search(Long productId, MovementType type, LocalDate from, LocalDate to, Pageable pageable) {
        Long bid = CurrentUser.businessId();
        DateRange range = DateRange.of(from, to, businesses.zone(bid));
        return movements.search(bid, branches.filter(), productId, type, range.fromOrMin(), range.toOrMax(), pageable);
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
