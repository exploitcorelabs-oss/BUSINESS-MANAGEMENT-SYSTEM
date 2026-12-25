package com.bms.purchasing;

import com.bms.accounting.PostingService;
import com.bms.accounting.SystemAccount;
import com.bms.audit.AuditService;
import com.bms.branch.BranchContext;
import com.bms.business.BusinessService;
import com.bms.common.ApiException;
import com.bms.common.Db;
import com.bms.common.Money;
import com.bms.common.PageResponse;
import com.bms.inventory.InventoryService;
import com.bms.inventory.MovementType;
import com.bms.inventory.StockMovement;
import com.bms.product.Product;
import com.bms.product.ProductRepository;
import com.bms.security.AuthUser;
import com.bms.security.CurrentUser;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.dao.EmptyResultDataAccessException;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.sql.Date;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * Purchase orders: order stock from a supplier, then receive it, all at once or in parts. Receiving adds stock
 * through the normal inventory movements and can update each product's cost price.
 */
@Service
public class PurchaseOrderService {
    private final NamedParameterJdbcTemplate jdbc;
    private final ProductRepository products;
    private final InventoryService inventory;
    private final BusinessService businesses;
    private final AuditService audit;
    private final BranchContext branches;
    private final PostingService postings;
    private final Db db;
    private final ObjectMapper mapper;

    public PurchaseOrderService(NamedParameterJdbcTemplate jdbc, ProductRepository products, InventoryService inventory,
                                BusinessService businesses, AuditService audit, BranchContext branches,
                                PostingService postings, Db db, ObjectMapper mapper) {
        this.branches = branches;
        this.postings = postings;
        this.db = db;
        this.mapper = mapper;
        this.jdbc = jdbc;
        this.products = products;
        this.inventory = inventory;
        this.businesses = businesses;
        this.audit = audit;
    }

    @Transactional
    public PurchasingDtos.Order create(PurchasingDtos.CreateOrderRequest req) {
        AuthUser me = CurrentUser.get();
        Map<String, Object> supplier = supplier(req.supplierId());
        if (!(Boolean) supplier.get("active")) {
            throw ApiException.badRequest("SUPPLIER_INACTIVE", "This supplier is inactive");
        }
        Set<Long> ids = req.items().stream().map(PurchasingDtos.OrderLineRequest::productId).collect(Collectors.toSet());
        if (ids.size() != req.items().size()) {
            throw ApiException.badRequest("DUPLICATE_LINE", "Each product can appear only once on an order")
                    .withKey("error.DUPLICATE_LINE_ORDER");
        }
        Map<Long, Product> found = products.findAllById(ids).stream()
                .filter(p -> p.getBusinessId().equals(me.businessId()))
                .collect(Collectors.toMap(Product::getId, Function.identity()));
        BigDecimal total = Money.zero();
        for (PurchasingDtos.OrderLineRequest l : req.items()) {
            Product p = found.get(l.productId());
            if (p == null) throw ApiException.badRequest("UNKNOWN_PRODUCT", "A product on the order was not found")
                    .withKey("error.UNKNOWN_PRODUCT_ORDER");
            if (!p.isTrackStock()) throw ApiException.badRequest("NOT_STOCKED", "\"" + p.getName()
                    + "\" is a service, so it has no stock").withArgs(p.getName());
            if (!p.isActive()) throw ApiException.badRequest("PRODUCT_ARCHIVED", "\"" + p.getName() + "\" is archived")
                    .withKey("error.PRODUCT_ARCHIVED_ORDER").withArgs(p.getName());
            total = total.add(Money.round(l.unitCost().multiply(BigDecimal.valueOf(l.quantity()))));
        }
        Long seq = jdbc.queryForObject("""
                update businesses set next_po_number = next_po_number + 1 where id = :bid returning next_po_number - 1
                """, new MapSqlParameterSource("bid", me.businessId()), Long.class);
        String number = "PO-" + String.format("%06d", seq);
        Long id = jdbc.queryForObject("""
                insert into purchase_orders (business_id, po_number, supplier_id, status, expected_date, note,
                                             total_cost, created_by, branch_id)
                values (:bid, :number, :sid, 'ORDERED', :expected, :note, :total, :uid, :branch) returning id
                """, new MapSqlParameterSource("bid", me.businessId()).addValue("number", number)
                .addValue("sid", req.supplierId()).addValue("branch", branches.current())
                .addValue("expected", req.expectedDate() == null ? null : Date.valueOf(req.expectedDate()))
                .addValue("note", blank(req.note())).addValue("total", total).addValue("uid", me.userId()), Long.class);
        for (PurchasingDtos.OrderLineRequest l : req.items()) {
            jdbc.update("""
                    insert into purchase_order_items (purchase_order_id, product_id, product_name, quantity_ordered, unit_cost)
                    values (:po, :pid, :name, :qty, :cost)
                    """, new MapSqlParameterSource("po", id).addValue("pid", l.productId())
                    .addValue("name", found.get(l.productId()).getName()).addValue("qty", l.quantity())
                    .addValue("cost", Money.round(l.unitCost())));
        }
        Map<String, Object> d = new LinkedHashMap<>();
        d.put("poNumber", number);
        d.put("supplier", supplier.get("name"));
        d.put("lines", req.items().size());
        d.put("totalCost", total);
        audit.record("PURCHASE_ORDER_CREATED", "PURCHASE_ORDER", id, d);
        return get(id);
    }

    @Transactional
    public PurchasingDtos.Order receive(Long id, PurchasingDtos.ReceiveRequest req) {
        Map<String, Object> po = lockOrder(id);
        String status = (String) po.get("status");
        if (!status.equals("ORDERED") && !status.equals("PARTIALLY_RECEIVED")) {
            throw ApiException.conflict("ORDER_CLOSED", "This order is " + status.toLowerCase().replace('_', ' '))
                    .withKey("error.ORDER_CLOSED." + status);
        }
        String number = (String) po.get("po_number");
        String supplierName = (String) supplier(((Number) po.get("supplier_id")).longValue()).get("name");
        Map<Long, PurchasingDtos.OrderLine> lines = lines(id).stream()
                .collect(Collectors.toMap(PurchasingDtos.OrderLine::id, Function.identity()));
        Long branchId = ((Number) po.get("branch_id")).longValue();
        Map<Long, Integer> qty = new LinkedHashMap<>();
        Map<Long, InventoryService.Batch> batches = new HashMap<>();
        for (PurchasingDtos.ReceiveLineRequest r : req.items()) {
            if (r.quantity() == 0) continue;
            PurchasingDtos.OrderLine line = lines.get(r.itemId());
            if (line == null) throw ApiException.badRequest("UNKNOWN_LINE", "An item is not part of this order")
                    .withKey("error.UNKNOWN_LINE_ORDER");
            if (qty.containsKey(r.itemId())) throw ApiException.badRequest("DUPLICATE_LINE", "Each line can appear only once")
                    .withKey("error.DUPLICATE_LINE_RECEIPT");
            int remaining = line.quantityOrdered() - line.quantityReceived();
            if (r.quantity() > remaining) {
                throw ApiException.badRequest("RECEIVE_TOO_MANY", "Only " + remaining + " of \"" + line.productName()
                        + "\" are still to be received")
                        .withArgs(String.valueOf(remaining), line.productName());
            }
            qty.put(r.itemId(), r.quantity());
            batches.put(r.itemId(), new InventoryService.Batch(blank(r.batchNumber()), r.expiryDate(), r.quantity()));
        }
        if (qty.isEmpty()) throw ApiException.badRequest("NOTHING_TO_RECEIVE", "Enter a quantity for at least one item");

        boolean updateCost = req.updateCostPrices() == null || req.updateCostPrices();
        Set<Long> productIds = qty.keySet().stream().map(i -> lines.get(i).productId()).collect(Collectors.toSet());
        Map<Long, Product> locked = products.lockAll(CurrentUser.businessId(), productIds).stream()
                .collect(Collectors.toMap(Product::getId, Function.identity()));
        String receiptNumber = db.nextNumber(CurrentUser.businessId(), "GOODS_RECEIPT", "GRN");
        List<Map<String, Object>> received = new ArrayList<>();
        BigDecimal receivedCost = Money.zero();
        for (Map.Entry<Long, Integer> e : qty.entrySet()) {
            PurchasingDtos.OrderLine line = lines.get(e.getKey());
            Product p = locked.get(line.productId());
            StockMovement m = inventory.applyMovement(p, branchId, e.getValue(), MovementType.RECEIVE,
                    InventoryService.Source.of("Received on " + number + " from " + supplierName)).movement();
            inventory.addBatch(p.getId(), branchId, batches.get(e.getKey()));
            postings.movement(m.getId(), SystemAccount.GOODS_NOT_BILLED, line.unitCost());
            receivedCost = receivedCost.add(Money.round(line.unitCost().multiply(BigDecimal.valueOf(e.getValue()))));
            Map<String, Object> r = new LinkedHashMap<>();
            r.put("product", line.productName());
            r.put("quantity", e.getValue());
            r.put("unitCost", line.unitCost());
            if (updateCost && (p.getCostPrice() == null || p.getCostPrice().compareTo(line.unitCost()) != 0)) {
                r.put("costBefore", p.getCostPrice());
                r.put("costAfter", line.unitCost());
                inventory.changeCost(p, line.unitCost());
            }
            received.add(r);
            jdbc.update("update purchase_order_items set quantity_received = quantity_received + :q where id = :id",
                    new MapSqlParameterSource("q", e.getValue()).addValue("id", e.getKey()));
        }
        db.insert("""
                insert into goods_receipts (business_id, receipt_number, purchase_order_id, supplier_id, branch_id, total_cost, items, user_id)
                values (:bid, :number, :po, :supplier, :branch, :total, :items, :uid)
                """, Db.p("bid", CurrentUser.businessId(), "number", receiptNumber, "po", id, "supplier", po.get("supplier_id"),
                "branch", branchId, "total", receivedCost, "items", json(received), "uid", CurrentUser.get().userId()));
        Integer open = jdbc.queryForObject("""
                select count(*) from purchase_order_items where purchase_order_id = :id and quantity_received < quantity_ordered
                """, new MapSqlParameterSource("id", id), Integer.class);
        String newStatus = open != null && open == 0 ? "RECEIVED" : "PARTIALLY_RECEIVED";
        jdbc.update("update purchase_orders set status = :s, updated_at = now() where id = :id",
                new MapSqlParameterSource("s", newStatus).addValue("id", id));
        audit.record("PURCHASE_ORDER_RECEIVED", "PURCHASE_ORDER", id,
                Map.of("poNumber", number, "receiptNumber", receiptNumber, "status", newStatus, "items", received));
        return get(id);
    }

    @Transactional
    public PurchasingDtos.Order cancel(Long id, PurchasingDtos.CancelRequest req) {
        Map<String, Object> po = lockOrder(id);
        String status = (String) po.get("status");
        if (!status.equals("ORDERED") && !status.equals("PARTIALLY_RECEIVED")) {
            throw ApiException.conflict("ORDER_CLOSED", "This order is " + status.toLowerCase().replace('_', ' '))
                    .withKey("error.ORDER_CLOSED." + status);
        }
        String oldNote = (String) po.get("note");
        String note = (oldNote == null ? "" : oldNote + "\n") + "Cancelled: " + req.reason().trim();
        jdbc.update("update purchase_orders set status = 'CANCELLED', note = :note, updated_at = now() where id = :id",
                new MapSqlParameterSource("note", note.length() > 500 ? note.substring(0, 500) : note).addValue("id", id));
        audit.record("PURCHASE_ORDER_CANCELLED", "PURCHASE_ORDER", id,
                Map.of("poNumber", po.get("po_number"), "reason", req.reason().trim()));
        return get(id);
    }

    @Transactional(readOnly = true)
    public PurchasingDtos.Order get(Long id) {
        List<PurchasingDtos.Order> l = orders(" and o.id = :id and (cast(:branch as bigint) is null or o.branch_id = :branch)",
                new MapSqlParameterSource("id", id).addValue("branch", CurrentUser.get().branchId()), true);
        if (l.isEmpty()) throw ApiException.notFound("Purchase order");
        return l.get(0);
    }

    @Transactional(readOnly = true)
    public PageResponse<PurchasingDtos.Order> search(PurchasingDtos.Status status, Long supplierId, int page, int size) {
        int safeSize = Math.min(Math.max(size, 1), 100);
        int safePage = Math.max(page, 0);
        MapSqlParameterSource p = new MapSqlParameterSource("status", status == null ? null : status.name())
                .addValue("sid", supplierId).addValue("bid", CurrentUser.businessId()).addValue("branch", branches.filter());
        String where = " and (cast(:status as varchar) is null or o.status = :status)"
                + " and (cast(:sid as bigint) is null or o.supplier_id = :sid)"
                + " and (cast(:branch as bigint) is null or o.branch_id = :branch)";
        Long total = jdbc.queryForObject("select count(*) from purchase_orders o where o.business_id = :bid" + where,
                p, Long.class);
        p.addValue("limit", safeSize).addValue("offset", safePage * safeSize);
        List<PurchasingDtos.Order> content = orders(where + " order by o.created_at desc, o.id desc limit :limit offset :offset", p, false);
        long t = total == null ? 0 : total;
        return new PageResponse<>(content, safePage, safeSize, t, (int) ((t + safeSize - 1) / safeSize));
    }

    /**
     * Products to reorder. Uses the last 30 days of sales to estimate how fast each product sells, then suggests
     * enough to cover coverDays of sales (and at least twice the low-stock level), minus stock already on order.
     */
    @Transactional(readOnly = true)
    public List<PurchasingDtos.ReorderSuggestion> suggestions(int coverDays) {
        int cover = Math.min(Math.max(coverDays, 1), 120);
        Long bid = CurrentUser.businessId();
        ZoneId zone = businesses.zone(bid);
        Instant since = Instant.now().minus(30, ChronoUnit.DAYS);
        List<PurchasingDtos.ReorderSuggestion> out = new ArrayList<>();
        jdbc.query("""
                with sold as (
                    select i.product_id, sum(i.quantity - i.refunded_quantity) as qty
                    from sale_items i join sales s on s.id = i.sale_id
                    where s.business_id = :bid and s.created_at >= :since
                    group by i.product_id
                ), on_order as (
                    select i.product_id, sum(i.quantity_ordered - i.quantity_received) as qty
                    from purchase_order_items i join purchase_orders o on o.id = i.purchase_order_id
                    where o.business_id = :bid and o.status in ('ORDERED', 'PARTIALLY_RECEIVED')
                    group by i.product_id
                ), last_cost as (
                    select distinct on (i.product_id) i.product_id, i.unit_cost
                    from purchase_order_items i join purchase_orders o on o.id = i.purchase_order_id
                    where o.business_id = :bid and o.status <> 'CANCELLED'
                    order by i.product_id, o.created_at desc
                )
                select p.id, p.name, p.barcode, p.category, p.stock_quantity, p.low_stock_threshold, p.cost_price,
                       coalesce(sold.qty, 0) as sold30, coalesce(on_order.qty, 0) as on_order, last_cost.unit_cost
                from products p
                left join sold on sold.product_id = p.id
                left join on_order on on_order.product_id = p.id
                left join last_cost on last_cost.product_id = p.id
                where p.business_id = :bid and p.active and p.track_stock
                order by p.name
                """, new MapSqlParameterSource("bid", bid).addValue("since", Timestamp.from(since)), (ResultSet rs) -> {
            int stock = rs.getInt("stock_quantity");
            int threshold = rs.getInt("low_stock_threshold");
            int onOrder = rs.getInt("on_order");
            BigDecimal perDay = BigDecimal.valueOf(Math.max(rs.getLong("sold30"), 0))
                    .divide(BigDecimal.valueOf(30), 2, RoundingMode.HALF_UP);
            Integer daysLeft = perDay.signum() == 0 ? null
                    : BigDecimal.valueOf(Math.max(stock, 0)).divide(perDay, 0, RoundingMode.DOWN).intValue();
            boolean low = stock <= threshold;
            boolean runningOut = daysLeft != null && daysLeft < cover;
            if (!low && !runningOut) return;
            int target = Math.max(perDay.multiply(BigDecimal.valueOf(cover)).setScale(0, RoundingMode.CEILING).intValue(),
                    threshold * 2);
            int suggested = Math.max(target, threshold + 1) - stock - onOrder;
            if (suggested <= 0) return;
            BigDecimal cost = rs.getBigDecimal("unit_cost") != null ? rs.getBigDecimal("unit_cost") : rs.getBigDecimal("cost_price");
            out.add(new PurchasingDtos.ReorderSuggestion(rs.getLong("id"), rs.getString("name"), rs.getString("barcode"),
                    rs.getString("category"), stock, threshold, onOrder, perDay, daysLeft, suggested, cost));
        });
        out.sort(Comparator.comparing((PurchasingDtos.ReorderSuggestion s) -> s.daysOfStockLeft() == null
                ? (s.stock() <= 0 ? -1 : Integer.MAX_VALUE) : s.daysOfStockLeft()).thenComparing(PurchasingDtos.ReorderSuggestion::name));
        return out;
    }

    private Map<String, Object> supplier(Long id) {
        try {
            return jdbc.queryForMap("select id, name, active from suppliers where id = :id and business_id = :bid",
                    new MapSqlParameterSource("id", id).addValue("bid", CurrentUser.businessId()));
        } catch (EmptyResultDataAccessException e) {
            throw ApiException.notFound("Supplier");
        }
    }

    private Map<String, Object> lockOrder(Long id) {
        try {
            return jdbc.queryForMap("select * from purchase_orders where id = :id and business_id = :bid"
                            + " and (cast(:branch as bigint) is null or branch_id = :branch) for update",
                    new MapSqlParameterSource("id", id).addValue("bid", CurrentUser.businessId())
                            .addValue("branch", CurrentUser.get().branchId()));
        } catch (EmptyResultDataAccessException e) {
            throw ApiException.notFound("Purchase order");
        }
    }

    private List<PurchasingDtos.OrderLine> lines(Long orderId) {
        return jdbc.query("""
                select i.*, p.barcode, p.stock_quantity from purchase_order_items i join products p on p.id = i.product_id
                where i.purchase_order_id = :id order by i.id
                """, new MapSqlParameterSource("id", orderId), (rs, n) -> new PurchasingDtos.OrderLine(rs.getLong("id"),
                rs.getLong("product_id"), rs.getString("product_name"), rs.getString("barcode"),
                rs.getInt("quantity_ordered"), rs.getInt("quantity_received"), rs.getBigDecimal("unit_cost"),
                Money.round(rs.getBigDecimal("unit_cost").multiply(BigDecimal.valueOf(rs.getInt("quantity_ordered")))),
                rs.getInt("stock_quantity")));
    }

    private List<PurchasingDtos.Order> orders(String where, MapSqlParameterSource p, boolean withLines) {
        p.addValue("bid", CurrentUser.businessId());
        return jdbc.query("""
                select o.*, s.name as supplier_name, s.phone as supplier_phone, u.full_name as created_by_name, b.name as branch_name,
                       (select coalesce(sum(i.unit_cost * i.quantity_received), 0) from purchase_order_items i
                        where i.purchase_order_id = o.id) as received_cost
                from purchase_orders o join suppliers s on s.id = o.supplier_id join users u on u.id = o.created_by
                join branches b on b.id = o.branch_id
                where o.business_id = :bid
                """ + where, p, (rs, n) -> map(rs, withLines));
    }

    private PurchasingDtos.Order map(ResultSet rs, boolean withLines) throws SQLException {
        long id = rs.getLong("id");
        return new PurchasingDtos.Order(id, rs.getString("po_number"), rs.getLong("supplier_id"),
                rs.getString("supplier_name"), rs.getString("supplier_phone"),
                PurchasingDtos.Status.valueOf(rs.getString("status")),
                rs.getDate("expected_date") == null ? null : rs.getDate("expected_date").toLocalDate(),
                rs.getString("note"), rs.getBigDecimal("total_cost"), Money.round(rs.getBigDecimal("received_cost")),
                rs.getString("created_by_name"), rs.getTimestamp("created_at").toInstant(),
                rs.getTimestamp("updated_at").toInstant(), withLines ? lines(id) : List.of(),
                rs.getLong("branch_id"), rs.getString("branch_name"));
    }

    private String json(Object value) {
        try {
            return mapper.writeValueAsString(value);
        } catch (com.fasterxml.jackson.core.JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
    }

    private static String blank(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }
}
