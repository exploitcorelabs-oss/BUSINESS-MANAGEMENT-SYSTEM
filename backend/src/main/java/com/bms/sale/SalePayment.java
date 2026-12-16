package com.bms.sale;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.math.BigDecimal;
import java.time.Instant;

/** amount is what the payment contributed to the sale; amountTendered is what was handed over (cash may include change). */
@Entity
@Table(name = "sale_payments")
@Getter
@Setter
public class SalePayment {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "sale_id")
    private Sale sale;

    @Enumerated(EnumType.STRING)
    private PaymentMethod method;
    private BigDecimal amount;
    private BigDecimal amountTendered;
    private String reference;
    @Column(updatable = false)
    private Instant createdAt;

    @PrePersist
    void onCreate() {
        if (createdAt == null) createdAt = Instant.now();
    }
}
