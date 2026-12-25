package com.bms.purchasing;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

public final class PurchasingDtos {
    private PurchasingDtos() {}

    public enum Status { ORDERED, PARTIALLY_RECEIVED, RECEIVED, CANCELLED }

    public record SupplierRequest(@NotBlank @Size(max = 150) String name,
                                  @Size(max = 150) String contactPerson,
                                  @Size(max = 50) String phone,
                                  @Email @Size(max = 254) String email,
                                  @Size(max = 300) String address,
                                  @Size(max = 500) String notes,
                                  Boolean active,
                                  @Min(0) @Max(365) Integer paymentDays) {}

    public record Supplier(Long id, String name, String contactPerson, String phone, String email, String address,
                           String notes, boolean active, long openOrders, Instant createdAt, BigDecimal balance, int paymentDays) {}

    public record OrderLineRequest(@NotNull Long productId,
                                   @NotNull @Min(1) @Max(1_000_000) Integer quantity,
                                   @NotNull @DecimalMin("0.00") @Digits(integer = 12, fraction = 2) BigDecimal unitCost) {}

    public record CreateOrderRequest(@NotNull Long supplierId,
                                     LocalDate expectedDate,
                                     @Size(max = 500) String note,
                                     @NotEmpty @Size(max = 300) List<@Valid @NotNull OrderLineRequest> items) {}

    public record ReceiveLineRequest(@NotNull Long itemId, @NotNull @Min(0) Integer quantity,
                                     @Size(max = 60) String batchNumber, LocalDate expiryDate) {}

    /** updateCostPrices: set each product's cost price to the cost on this order (on by default). */
    public record ReceiveRequest(@NotEmpty List<@Valid @NotNull ReceiveLineRequest> items,
                                 Boolean updateCostPrices) {}

    public record CancelRequest(@NotBlank @Size(max = 500) String reason) {}

    public record OrderLine(Long id, Long productId, String productName, String barcode, int quantityOrdered,
                            int quantityReceived, BigDecimal unitCost, BigDecimal lineTotal, int currentStock) {}

    public record Order(Long id, String poNumber, Long supplierId, String supplierName, String supplierPhone,
                        Status status, LocalDate expectedDate, String note, BigDecimal totalCost,
                        BigDecimal receivedCost, String createdByName, Instant createdAt, Instant updatedAt,
                        List<OrderLine> items, Long branchId, String branchName) {}

    /**
     * A product worth reordering: it is at or below its low-stock level, or it will run out within the cover period
     * at its recent selling rate.
     */
    public record ReorderSuggestion(Long productId, String name, String barcode, String category, int stock,
                                    int lowStockThreshold, int onOrder, BigDecimal averageDailySales,
                                    Integer daysOfStockLeft, int suggestedQuantity, BigDecimal lastUnitCost) {}
}
