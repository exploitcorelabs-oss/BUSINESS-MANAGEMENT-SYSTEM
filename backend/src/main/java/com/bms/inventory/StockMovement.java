package com.bms.inventory;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.math.BigDecimal;
import java.time.Instant;

@Entity
@Table(name = "stock_movements")
@Getter
@Setter
public class StockMovement {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    private Long businessId;
    private Long productId;
    private int quantityChange;
    private int quantityAfter;
    @Enumerated(EnumType.STRING)
    private MovementType type;
    private String reason;
    private Long userId;
    private Long saleId;
    private Long refundId;
    private Long branchId;
    /** The product's cost price when the stock moved. */
    private BigDecimal unitCost;
    @Column(updatable = false)
    private Instant createdAt;

    @PrePersist
    void onCreate() {
        if (createdAt == null) createdAt = Instant.now();
    }
}
