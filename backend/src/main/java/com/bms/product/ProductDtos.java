package com.bms.product;

import jakarta.validation.constraints.*;

import java.math.BigDecimal;
import java.time.Instant;

public final class ProductDtos {
    private ProductDtos() {}

    public record ProductResponse(Long id, String name, String barcode, String category, BigDecimal sellingPrice,
                                  BigDecimal costPrice, int stockQuantity, int lowStockThreshold, BigDecimal taxRate,
                                  boolean active, boolean lowStock, long version, Instant createdAt, Instant updatedAt) {
        public static ProductResponse from(Product p, boolean includeCost) {
            return new ProductResponse(p.getId(), p.getName(), p.getBarcode(), p.getCategory(), p.getSellingPrice(),
                    includeCost ? p.getCostPrice() : null, p.getStockQuantity(), p.getLowStockThreshold(),
                    p.getTaxRate(), p.isActive(), p.isLowStock(), p.getVersion(), p.getCreatedAt(), p.getUpdatedAt());
        }
    }

    public record ProductRequest(
            @NotBlank @Size(max = 200) String name,
            @Size(max = 64) @Pattern(regexp = "^[\\x21-\\x7E]*$", message = "may contain only printable characters without spaces") String barcode,
            @Size(max = 100) String category,
            @NotNull @DecimalMin("0.00") @Digits(integer = 12, fraction = 2) BigDecimal sellingPrice,
            @DecimalMin("0.00") @Digits(integer = 12, fraction = 2) BigDecimal costPrice,
            @Min(0) @Max(100_000_000) Integer initialStock,
            @NotNull @Min(0) @Max(100_000_000) Integer lowStockThreshold,
            @DecimalMin("0") @DecimalMax("100") @Digits(integer = 3, fraction = 3) BigDecimal taxRate,
            Long version) {}
}
