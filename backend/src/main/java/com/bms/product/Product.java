package com.bms.product;

import com.bms.common.BaseTimestamps;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.math.BigDecimal;

@Entity
@Table(name = "products")
@Getter
@Setter
public class Product extends BaseTimestamps {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    private Long businessId;
    private String name;
    private String barcode;
    private String category;
    private BigDecimal sellingPrice;
    private BigDecimal costPrice;
    private int stockQuantity;
    private int lowStockThreshold;
    private BigDecimal taxRate;
    private boolean active;
    private String sku;
    private String unit = "pcs";
    private String description;
    /** False for services: they are sold but never counted. */
    private boolean trackStock = true;
    /** Ask for a batch number and expiry date when stock arrives. */
    private boolean trackBatches;
    /** Products that are variants of the same thing share a family. */
    private Long familyId;
    private String variantLabel;

    @Version
    private long version;

    public boolean isLowStock() {
        return trackStock && stockQuantity <= lowStockThreshold;
    }
}
