package com.bms.inventory;

import com.bms.accounting.PostingService;
import com.bms.accounting.SystemAccount;
import com.bms.audit.AuditService;
import com.bms.branch.BranchContext;
import com.bms.common.ApiException;
import com.bms.common.Db;
import com.bms.common.PageResponse;
import com.bms.product.Product;
import com.bms.product.ProductRepository;
import com.bms.security.AuthUser;
import com.bms.security.CurrentUser;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * Moves stock between branches. It leaves the sender when the transfer is made and arrives when the receiver
 * confirms it; in between it counts as stock in transit.
 */
@RestController
@RequestMapping("/api/transfers")
@PreAuthorize("hasAuthority('INVENTORY_MANAGE')")
public class TransferController {
    private final Db db;
    private final InventoryService inventory;
    private final ProductRepository products;
    private final PostingService postings;
    private final BranchContext branches;
    private final AuditService audit;
    private final ObjectMapper mapper;

    public TransferController(Db db, InventoryService inventory, ProductRepository products, PostingService postings,
                              BranchContext branches, AuditService audit, ObjectMapper mapper) {
        this.db = db;
        this.inventory = inventory;
        this.products = products;
        this.postings = postings;
        this.branches = branches;
        this.audit = audit;
        this.mapper = mapper;
    }

    public record LineRequest(@NotNull Long productId, @NotNull @Min(1) @Max(1_000_000) Integer quantity) {}
    public record TransferRequest(@NotNull Long fromBranchId, @NotNull Long toBranchId, @Size(max = 500) String note,
                                  @NotEmpty @Size(max = 300) List<@Valid @NotNull LineRequest> items) {}

    @GetMapping
    @Transactional(readOnly = true)
    public PageResponse<Map<String, Object>> list(@RequestParam(required = false) String status,
                                                  @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "25") int size) {
        return db.page("""
                select t.id, t.transfer_number, t.status, t.note, t.created_at, t.closed_at, t.from_branch_id, f.name as from_branch,
                       t.to_branch_id, d.name as to_branch, u.full_name as sent_by_name,
                       (select count(*) from stock_transfer_items i where i.transfer_id = t.id) as line_count,
                       (select sum(quantity) from stock_transfer_items i where i.transfer_id = t.id) as total_quantity
                """, """
                from stock_transfers t join branches f on f.id = t.from_branch_id join branches d on d.id = t.to_branch_id
                join users u on u.id = t.sent_by
                where t.business_id = :bid and (cast(:branch as bigint) is null or :branch in (t.from_branch_id, t.to_branch_id))
                  and (cast(:status as varchar) is null or t.status = :status)
                """, "t.created_at desc, t.id desc", Db.p("bid", CurrentUser.businessId(), "branch", branches.filter(),
                "status", Db.blank(status)), page, size);
    }

    @GetMapping("/{id}")
    @Transactional(readOnly = true)
    public Map<String, Object> get(@PathVariable Long id) {
        Map<String, Object> t = db.one("""
                select t.*, f.name as from_branch, d.name as to_branch, u.full_name as sent_by_name, c.full_name as closed_by_name
                from stock_transfers t join branches f on f.id = t.from_branch_id join branches d on d.id = t.to_branch_id
                join users u on u.id = t.sent_by left join users c on c.id = t.closed_by
                where t.id = :id and t.business_id = :bid and (cast(:branch as bigint) is null or :branch in (t.from_branch_id, t.to_branch_id))
                """, Db.p("id", id, "bid", CurrentUser.businessId(), "branch", CurrentUser.get().branchId()), () -> ApiException.notFound("Transfer"));
        t.put("items", db.rows("""
                select i.id, i.product_id, p.name as product_name, p.unit, p.barcode, i.quantity
                from stock_transfer_items i join products p on p.id = i.product_id where i.transfer_id = :id order by i.id
                """, Db.p("id", id)));
        return t;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public Map<String, Object> send(@Valid @RequestBody TransferRequest req) {
        AuthUser me = CurrentUser.get();
        if (req.fromBranchId().equals(req.toBranchId())) {
            throw ApiException.badRequest("SAME_BRANCH", "Choose two different branches");
        }
        Long from = branches.require(req.fromBranchId());
        Long to = branches.exists(req.toBranchId(), me.businessId());
        Map<Long, Integer> quantities = new LinkedHashMap<>();
        req.items().forEach(i -> quantities.merge(i.productId(), i.quantity(), Integer::sum));
        Map<Long, Product> locked = lock(quantities.keySet());
        String number = db.nextNumber(me.businessId(), "TRANSFER", "TR");
        long id = db.insert("""
                insert into stock_transfers (business_id, transfer_number, from_branch_id, to_branch_id, status, note, sent_by)
                values (:bid, :number, :from, :to, 'IN_TRANSIT', :note, :uid)
                """, Db.p("bid", me.businessId(), "number", number, "from", from, "to", to, "note", Db.blank(req.note()), "uid", me.userId()));
        quantities.forEach((productId, quantity) -> {
            InventoryService.Applied out = inventory.applyMovement(locked.get(productId), from, -quantity, MovementType.TRANSFER_OUT,
                    InventoryService.Source.of(number));
            postings.movement(out.movement().getId(), SystemAccount.STOCK_IN_TRANSIT, null);
            db.update("""
                    insert into stock_transfer_items (transfer_id, product_id, quantity, unit_cost, batches)
                    values (:id, :product, :quantity, :cost, :batches)
                    """, Db.p("id", id, "product", productId, "quantity", quantity, "cost", out.movement().getUnitCost(),
                    "batches", out.batches().isEmpty() ? null : write(out.batches())));
        });
        audit.record("TRANSFER_SENT", "TRANSFER", id, Map.of("number", number, "products", quantities.size()));
        return get(id);
    }

    @PostMapping("/{id}/receive")
    @Transactional
    public Map<String, Object> receive(@PathVariable Long id) {
        Map<String, Object> t = inTransit(id);
        branches.require(Db.id(t, "toBranchId"));
        return close(t, Db.id(t, "toBranchId"), "RECEIVED");
    }

    /** Brings the goods back to the branch that sent them. */
    @PostMapping("/{id}/cancel")
    @Transactional
    public Map<String, Object> cancel(@PathVariable Long id) {
        Map<String, Object> t = inTransit(id);
        branches.require(Db.id(t, "fromBranchId"));
        return close(t, Db.id(t, "fromBranchId"), "CANCELLED");
    }

    private Map<String, Object> inTransit(Long id) {
        Map<String, Object> t = db.one("select * from stock_transfers where id = :id and business_id = :bid for update",
                Db.p("id", id, "bid", CurrentUser.businessId()), () -> ApiException.notFound("Transfer"));
        if (!t.get("status").equals("IN_TRANSIT")) throw ApiException.conflict("TRANSFER_CLOSED", "This transfer is already finished");
        return t;
    }

    private Map<String, Object> close(Map<String, Object> t, Long into, String status) {
        Long id = Db.id(t, "id");
        List<Map<String, Object>> items = db.rows("select * from stock_transfer_items where transfer_id = :id order by id", Db.p("id", id));
        Map<Long, Product> locked = lock(items.stream().map(i -> Db.id(i, "productId")).collect(Collectors.toSet()));
        for (Map<String, Object> i : items) {
            Product p = locked.get(Db.id(i, "productId"));
            StockMovement in = inventory.applyMovement(p, into, ((Number) i.get("quantity")).intValue(), MovementType.TRANSFER_IN,
                    InventoryService.Source.of((String) t.get("transferNumber"))).movement();
            postings.movement(in.getId(), SystemAccount.STOCK_IN_TRANSIT, Db.dec(i, "unitCost"));
            if (i.get("batches") != null) read((String) i.get("batches")).forEach(b -> inventory.addBatch(p.getId(), into, b));
        }
        db.update("update stock_transfers set status = :status, closed_by = :uid, closed_at = now() where id = :id",
                Db.p("status", status, "uid", CurrentUser.get().userId(), "id", id));
        audit.record("TRANSFER_" + status, "TRANSFER", id, Map.of("number", t.get("transferNumber")));
        return get(id);
    }

    private Map<Long, Product> lock(Collection<Long> ids) {
        Map<Long, Product> found = products.lockAll(CurrentUser.businessId(), ids).stream().collect(Collectors.toMap(Product::getId, Function.identity()));
        if (found.size() != new HashSet<>(ids).size()) throw ApiException.notFound("Product");
        return found;
    }

    private String write(List<InventoryService.Batch> batches) {
        try {
            return mapper.writeValueAsString(batches);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
    }

    private List<InventoryService.Batch> read(String json) {
        try {
            return mapper.readValue(json, new TypeReference<>() {});
        } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
    }
}
