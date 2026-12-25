package com.bms.product;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;

public final class ProductDtos {
    private ProductDtos() {}

    public record ProductResponse(Long id, String name, String barcode, String category, BigDecimal sellingPrice,
                                  BigDecimal costPrice, int stockQuantity, int lowStockThreshold, BigDecimal taxRate,
                                  boolean active, boolean lowStock, long version, Instant createdAt, Instant updatedAt, String sku,
                                  String unit, String description, boolean trackStock, boolean trackBatches,
                                  Long familyId, String variantLabel, Integer branchStock) {
        /** branchStock is the quantity in the branch the user is working in; stockQuantity covers all branches. */
        public static ProductResponse from(Product p, boolean includeCost, Integer branchStock) {
            return new ProductResponse(p.getId(), p.getName(), p.getBarcode(), p.getCategory(), p.getSellingPrice(),
                    includeCost ? p.getCostPrice() : null, p.getStockQuantity(), p.getLowStockThreshold(),
                    p.getTaxRate(), p.isActive(), p.isLowStock(), p.getVersion(), p.getCreatedAt(), p.getUpdatedAt(),
                    p.getSku(), p.getUnit(), p.getDescription(), p.isTrackStock(), p.isTrackBatches(), p.getFamilyId(),
                    p.getVariantLabel(), branchStock);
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
            Long version,
            @Size(max = 64) String sku,
            @Size(max = 20) String unit,
            @Size(max = 1000) String description,
            Boolean trackStock,
            Boolean trackBatches) {}

    public record VariantLine(@NotBlank @Size(max = 100) String label,
                              @Size(max = 64) @Pattern(regexp = "^[\\x21-\\x7E]*$", message = "may contain only printable characters without spaces") String barcode,
                              @Size(max = 64) String sku,
                              @NotNull @DecimalMin("0.00") @Digits(integer = 12, fraction = 2) BigDecimal sellingPrice,
                              @DecimalMin("0.00") @Digits(integer = 12, fraction = 2) BigDecimal costPrice,
                              @Min(0) @Max(100_000_000) Integer initialStock) {}

    /** One product in several sizes, colours and so on. Each variant is a product of its own, with its own stock. */
    public record VariantsRequest(@NotBlank @Size(max = 90) String name,
                                  @Size(max = 100) String category,
                                  @Size(max = 20) String unit,
                                  @NotNull @Min(0) @Max(100_000_000) Integer lowStockThreshold,
                                  @DecimalMin("0") @DecimalMax("100") @Digits(integer = 3, fraction = 3) BigDecimal taxRate,
                                  @NotEmpty @Size(max = 100) List<@Valid @NotNull VariantLine> variants) {}

    public record ImportRequest(@NotEmpty @Size(max = 2000) List<@Valid @NotNull ProductRequest> products) {}
}
