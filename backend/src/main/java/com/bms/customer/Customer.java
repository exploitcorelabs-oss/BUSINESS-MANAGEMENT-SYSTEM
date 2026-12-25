package com.bms.customer;

import com.bms.common.BaseTimestamps;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.math.BigDecimal;

@Entity
@Table(name = "customers")
@Getter
@Setter
public class Customer extends BaseTimestamps {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    private Long businessId;
    private String name;
    private String phone;
    private String email;
    private String notes;
    private String company;
    private String address;
    private String taxNumber;
    private String segment;
    /** null: this customer cannot buy on credit. */
    private BigDecimal creditLimit;
    /** What the customer owes. Changed only by CreditService, together with a ledger entry. */
    @Column(insertable = false, updatable = false)
    private BigDecimal balance;
}
