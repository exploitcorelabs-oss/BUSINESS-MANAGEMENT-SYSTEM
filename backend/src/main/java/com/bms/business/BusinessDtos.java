package com.bms.business;

import jakarta.validation.constraints.*;

import java.math.BigDecimal;

public final class BusinessDtos {
    private BusinessDtos() {}

    public record BusinessResponse(Long id, String name, String currency, String timezone, boolean pricesIncludeTax,
                                   BigDecimal defaultTaxRate, String taxLabel, String taxNumber,
                                   boolean allowNegativeStock, boolean discountsEnabled, String receiptPrefix,
                                   String address, String phone, String receiptFooter, boolean requireOpenShift) {
        public static BusinessResponse from(Business b) {
            return new BusinessResponse(b.getId(), b.getName(), b.getCurrency(), b.getTimezone(), b.isPricesIncludeTax(),
                    b.getDefaultTaxRate(), b.getTaxLabel(), b.getTaxNumber(), b.isAllowNegativeStock(),
                    b.isDiscountsEnabled(), b.getReceiptPrefix(), b.getAddress(), b.getPhone(), b.getReceiptFooter(),
                    b.isRequireOpenShift());
        }
    }

    public record UpdateBusinessRequest(
            @NotBlank @Size(max = 200) String name,
            @NotBlank @Pattern(regexp = "[A-Z]{3}", message = "must be a 3-letter ISO currency code") String currency,
            @NotBlank @Size(max = 64) String timezone,
            boolean pricesIncludeTax,
            @NotNull @DecimalMin("0") @DecimalMax("100") @Digits(integer = 3, fraction = 3) BigDecimal defaultTaxRate,
            @NotBlank @Size(max = 30) String taxLabel,
            @Size(max = 60) String taxNumber,
            boolean allowNegativeStock,
            boolean discountsEnabled,
            @NotBlank @Size(max = 10) @Pattern(regexp = "[A-Za-z0-9-]+", message = "use letters, digits and dashes only") String receiptPrefix,
            @Size(max = 300) String address,
            @Size(max = 50) String phone,
            @Size(max = 300) String receiptFooter,
            boolean requireOpenShift) {}
}
