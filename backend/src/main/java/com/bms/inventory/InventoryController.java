package com.bms.inventory;

import com.bms.common.PageResponse;
import com.bms.common.Pages;
import com.bms.product.Product;
import com.bms.product.ProductRepository;
import com.bms.sale.SaleRepository;
import com.bms.security.CurrentUser;
import com.bms.user.UserRepository;
import jakarta.validation.Valid;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Sort;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api/inventory")
@PreAuthorize("hasAuthority('INVENTORY_MANAGE')")
public class InventoryController {
    private final InventoryService service;
    private final ProductRepository products;
    private final UserRepository users;
    private final SaleRepository sales;

    public InventoryController(InventoryService service, ProductRepository products, UserRepository users,
                               SaleRepository sales) {
        this.service = service;
        this.products = products;
        this.users = users;
        this.sales = sales;
    }

    @PostMapping("/receive")
    @ResponseStatus(HttpStatus.CREATED)
    public InventoryDtos.MovementResponse receive(@Valid @RequestBody InventoryDtos.ReceiveRequest req) {
        StockMovement m = service.receive(req);
        return toResponses(List.of(m)).get(0);
    }

    @PostMapping("/adjust")
    @ResponseStatus(HttpStatus.CREATED)
    public InventoryDtos.MovementResponse adjust(@Valid @RequestBody InventoryDtos.AdjustRequest req) {
        StockMovement m = service.adjust(req);
        return toResponses(List.of(m)).get(0);
    }

    /** Sets several products to their counted quantity in one go. */
    @PostMapping("/count")
    public Map<String, Object> count(@Valid @RequestBody InventoryDtos.CountRequest req) {
        return Map.of("changed", service.count(req));
    }

    @GetMapping("/batches")
    public List<Map<String, Object>> batches(@RequestParam(required = false) Long productId,
                                             @RequestParam(required = false) Integer withinDays) {
        return service.batches(productId, withinDays);
    }

    @PostMapping("/batches/{id}/write-off")
    public InventoryDtos.MovementResponse writeOff(@PathVariable Long id, @Valid @RequestBody InventoryDtos.WriteOffRequest req) {
        return toResponses(List.of(service.writeOffBatch(id, req.reason()))).get(0);
    }

    @GetMapping("/movements")
    @Transactional(readOnly = true)
    public PageResponse<InventoryDtos.MovementResponse> movements(
            @RequestParam(required = false) Long productId,
            @RequestParam(required = false) MovementType type,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "50") int size) {
        Page<StockMovement> result = service.search(productId, type, from, to,
                Pages.of(page, size, Sort.by(Sort.Direction.DESC, "createdAt", "id")));
        List<InventoryDtos.MovementResponse> content = toResponses(result.getContent());
        return new PageResponse<>(content, result.getNumber(), result.getSize(), result.getTotalElements(),
                result.getTotalPages());
    }

    private List<InventoryDtos.MovementResponse> toResponses(List<StockMovement> list) {
        Long bid = CurrentUser.businessId();
        Set<Long> productIds = list.stream().map(StockMovement::getProductId).collect(Collectors.toSet());
        Map<Long, Product> productMap = products.findAllById(productIds).stream()
                .filter(p -> p.getBusinessId().equals(bid))
                .collect(Collectors.toMap(Product::getId, Function.identity()));
        Map<Long, String> userNames = users.findByBusinessId(bid).stream()
                .collect(Collectors.toMap(u -> u.getId(), u -> u.getFullName()));
        Set<Long> saleIds = list.stream().map(StockMovement::getSaleId).filter(Objects::nonNull).collect(Collectors.toSet());
        Map<Long, String> receipts = new HashMap<>();
        if (!saleIds.isEmpty()) {
            sales.findAllById(saleIds).forEach(s -> receipts.put(s.getId(), s.getReceiptNumber()));
        }
        return list.stream().map(m -> {
            Product p = productMap.get(m.getProductId());
            return new InventoryDtos.MovementResponse(m.getId(), m.getProductId(), p == null ? null : p.getName(),
                    p == null ? null : p.getBarcode(), m.getQuantityChange(), m.getQuantityAfter(), m.getType(),
                    m.getReason(), m.getUserId(), userNames.get(m.getUserId()), m.getSaleId(),
                    m.getSaleId() == null ? null : receipts.get(m.getSaleId()), m.getRefundId(), m.getCreatedAt(), m.getBranchId());
        }).toList();
    }
}
