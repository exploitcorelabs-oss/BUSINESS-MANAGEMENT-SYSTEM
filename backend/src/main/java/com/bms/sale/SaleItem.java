package com.bms.sale;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.math.BigDecimal;

/** A sold line. Name, barcode, prices and tax are copied from the product so later product edits do not change history. */
@Entity
@Table(name = "sale_items")
@Getter
@Setter
public class SaleItem {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "sale_id")
    private Sale sale;

    private int lineNo;
    private Long productId;
    private String productName;
    private String barcode;
    private String category;
    private BigDecimal unitPrice;
    private BigDecimal costPrice;
    private int quantity;
    private BigDecimal discountAmount;
    private BigDecimal taxRate;
    private BigDecimal taxAmount;
    private BigDecimal lineTotal;
    private int refundedQuantity;
}
