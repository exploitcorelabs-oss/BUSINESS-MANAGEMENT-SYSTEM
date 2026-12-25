package com.bms.business;

import com.bms.common.BaseTimestamps;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.math.BigDecimal;

@Entity
@Table(name = "businesses")
@Getter
@Setter
public class Business extends BaseTimestamps {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    private String name;
    private String currency;
    private String timezone;
    private boolean pricesIncludeTax;
    private BigDecimal defaultTaxRate;
    private String taxLabel;
    private String taxNumber;
    private boolean allowNegativeStock;
    private boolean discountsEnabled;
    private String receiptPrefix;
    private long nextReceiptNumber;
    private long nextRefundNumber;
    private String address;
    private String phone;
    private String receiptFooter;
    /** When on, cashiers must open a cash drawer shift before they can sell. */
    private boolean requireOpenShift;
    private String businessType = "RETAIL";
    private String businessSize = "SMALL";
    private String email;
    /** A small image as a data: URL. */
    private String logo;
    /** Switched-on modules, comma separated; see Module. */
    private String modules = "POS,INVOICING,INVENTORY,PURCHASING,CRM,EXPENSES,ACCOUNTING,HR,BRANCHES";
    /** Ways customers can pay at the till, comma separated. */
    private String paymentMethods = "CASH,CARD,MOBILE_MONEY";
    private boolean receiptShowLogo = true;
    private boolean receiptShowTax = true;
    private int invoiceTermsDays = 30;
    private boolean onboardingCompleted;
}
