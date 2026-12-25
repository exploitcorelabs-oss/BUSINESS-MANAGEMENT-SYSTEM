package com.bms.business;

import com.bms.module.Module;
import jakarta.validation.constraints.*;

import java.math.BigDecimal;
import java.util.List;
import java.util.Set;

public final class BusinessDtos {
    private BusinessDtos() {}

    public record BusinessResponse(Long id, String name, String currency, String timezone, boolean pricesIncludeTax,
                                   BigDecimal defaultTaxRate, String taxLabel, String taxNumber,
                                   boolean allowNegativeStock, boolean discountsEnabled, String receiptPrefix,
                                   String address, String phone, String receiptFooter, boolean requireOpenShift,
                                   String businessType, String businessSize, String email, String logo,
                                   List<String> modules, List<String> paymentMethods, boolean receiptShowLogo,
                                   boolean receiptShowTax, int invoiceTermsDays, boolean onboardingCompleted) {
        public static BusinessResponse from(Business b) {
            return new BusinessResponse(b.getId(), b.getName(), b.getCurrency(), b.getTimezone(), b.isPricesIncludeTax(),
                    b.getDefaultTaxRate(), b.getTaxLabel(), b.getTaxNumber(), b.isAllowNegativeStock(),
                    b.isDiscountsEnabled(), b.getReceiptPrefix(), b.getAddress(), b.getPhone(), b.getReceiptFooter(),
                    b.isRequireOpenShift(), b.getBusinessType(), b.getBusinessSize(), b.getEmail(), b.getLogo(),
                    list(b.getModules()), list(b.getPaymentMethods()), b.isReceiptShowLogo(), b.isReceiptShowTax(),
                    b.getInvoiceTermsDays(), b.isOnboardingCompleted());
        }
    }

    private static List<String> list(String csv) {
        return csv.isEmpty() ? List.of() : List.of(csv.split(","));
    }

    /** null for a field added after the first version leaves it as it is, so older clients keep working. */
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
            boolean requireOpenShift,
            @Pattern(regexp = BUSINESS_TYPES) String businessType,
            @Pattern(regexp = BUSINESS_SIZES) String businessSize,
            @Email @Size(max = 254) String email,
            Boolean receiptShowLogo,
            Boolean receiptShowTax,
            @Min(0) @Max(365) Integer invoiceTermsDays,
            @Size(min = 1, max = 4) Set<@NotNull TillMethod> paymentMethods) {}

    public static final String BUSINESS_TYPES = "RETAIL|SUPERMARKET|WHOLESALE|RESTAURANT|PHARMACY|FASHION|ELECTRONICS|HARDWARE|SALON|SERVICES|MANUFACTURING|OTHER";
    public static final String BUSINESS_SIZES = "SOLO|SMALL|MEDIUM|LARGE";

    public enum TillMethod { CASH, CARD, MOBILE_MONEY, BANK }

    public record ModulesRequest(@NotNull Set<@NotNull Module> modules) {}

    /** A PNG, JPEG or WebP picture of at most about 200 KB as a data: URL, or null to remove the logo. */
    public record LogoRequest(@Size(max = 280_000)
                              @Pattern(regexp = "data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+", message = "must be a PNG, JPEG or WebP picture")
                              String logo) {}
}
