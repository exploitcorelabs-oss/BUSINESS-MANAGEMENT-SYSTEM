package com.bms.inventory;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

public final class InventoryDtos {
    private InventoryDtos() {}

    public record ReceiveRequest(@NotNull Long productId,
                                 @NotNull @Min(1) @Max(100_000_000) Integer quantity,
                                 @NotBlank @Size(max = 500) String reason,
                                 @Size(max = 60) String batchNumber,
                                 LocalDate expiryDate) {}

    public record AdjustRequest(@NotNull Long productId,
                                @NotNull @Min(-100_000_000) @Max(100_000_000) Integer quantityChange,
                                @NotBlank @Size(max = 500) String reason) {}

    public record CountLine(@NotNull Long productId, @NotNull @Min(0) @Max(100_000_000) Integer counted) {}

    public record CountRequest(@NotEmpty @Size(max = 1000) List<@Valid @NotNull CountLine> items,
                               @NotBlank @Size(max = 500) String reason) {}

    public record WriteOffRequest(@NotBlank @Size(max = 500) String reason) {}

    public record MovementResponse(Long id, Long productId, String productName, String productBarcode,
                                   int quantityChange, int quantityAfter, MovementType type, String reason,
                                   Long userId, String userName, Long saleId, String receiptNumber, Long refundId,
                                   Instant createdAt, Long branchId) {}
}
