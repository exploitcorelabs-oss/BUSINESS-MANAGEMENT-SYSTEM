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

    @Version
    private long version;

    public boolean isLowStock() {
        return stockQuantity <= lowStockThreshold;
    }
}
