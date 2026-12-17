package com.bms.purchasing;

import com.bms.common.PageResponse;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/purchase-orders")
@PreAuthorize("hasAnyRole('OWNER','MANAGER')")
public class PurchaseOrderController {
    private final PurchaseOrderService orders;

    public PurchaseOrderController(PurchaseOrderService orders) {
        this.orders = orders;
    }

    @GetMapping
    public PageResponse<PurchasingDtos.Order> search(@RequestParam(required = false) PurchasingDtos.Status status,
                                                     @RequestParam(required = false) Long supplierId,
                                                     @RequestParam(defaultValue = "0") int page,
                                                     @RequestParam(defaultValue = "25") int size) {
        return orders.search(status, supplierId, page, size);
    }

    @GetMapping("/suggestions")
    public List<PurchasingDtos.ReorderSuggestion> suggestions(@RequestParam(defaultValue = "14") int coverDays) {
        return orders.suggestions(coverDays);
    }

    @GetMapping("/{id}")
    public PurchasingDtos.Order get(@PathVariable Long id) {
        return orders.get(id);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public PurchasingDtos.Order create(@Valid @RequestBody PurchasingDtos.CreateOrderRequest req) {
        return orders.create(req);
    }

    @PostMapping("/{id}/receive")
    public PurchasingDtos.Order receive(@PathVariable Long id, @Valid @RequestBody PurchasingDtos.ReceiveRequest req) {
        return orders.receive(id, req);
    }

    @PostMapping("/{id}/cancel")
    public PurchasingDtos.Order cancel(@PathVariable Long id, @Valid @RequestBody PurchasingDtos.CancelRequest req) {
        return orders.cancel(id, req);
    }
}
