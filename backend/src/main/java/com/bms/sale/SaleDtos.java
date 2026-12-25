package com.bms.sale;

import com.bms.business.BusinessDtos;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;

public final class SaleDtos {
    private SaleDtos() {}

    public record SaleItemRequest(@NotNull Long productId,
                                  @NotNull @Min(1) @Max(100_000) Integer quantity,
                                  @DecimalMin("0.00") @Digits(integer = 12, fraction = 2) BigDecimal discount) {}

    public record PaymentRequest(@NotNull PaymentMethod method,
                                 @NotNull @DecimalMin(value = "0.01") @Digits(integer = 12, fraction = 2) BigDecimal amount,
                                 @Size(max = 100) String reference) {}

    public record CreateSaleRequest(@NotNull UUID clientRequestId,
                                    Long customerId,
                                    @NotEmpty @Size(max = 500) List<@Valid @NotNull SaleItemRequest> items,
                                    @NotNull @Size(max = 10) List<@Valid @NotNull PaymentRequest> payments,
                                    @DecimalMin("0.00") BigDecimal expectedTotal,
                                    @Size(max = 500) String note) {}

    public record RefundItemRequest(@NotNull Long saleItemId,
                                    @NotNull @Min(1) Integer quantity,
                                    boolean restock) {}

    public record CreateRefundRequest(@NotEmpty @Size(max = 500) List<@Valid @NotNull RefundItemRequest> items,
                                      @NotBlank @Size(max = 500) String reason,
                                      @NotNull PaymentMethod method) {}

    public record SaleSummary(Long id, String receiptNumber, Instant createdAt, Long cashierId, String cashierName,
                              Long customerId, String customerName, SaleStatus status, BigDecimal total,
                              BigDecimal refundedTotal, List<PaymentMethod> paymentMethods, SaleKind kind) {}

    public record SaleItemResponse(Long id, int lineNo, Long productId, String productName, String barcode,
                                   BigDecimal unitPrice, int quantity, BigDecimal discountAmount, BigDecimal taxRate,
                                   BigDecimal taxAmount, BigDecimal lineTotal, int refundedQuantity) {}

    public record PaymentResponse(Long id, PaymentMethod method, BigDecimal amount, BigDecimal amountTendered,
                                  String reference) {}

    public record RefundItemResponse(Long id, Long saleItemId, String productName, int quantity, BigDecimal amount,
                                     BigDecimal taxAmount, boolean restocked) {}

    public record RefundResponse(Long id, String refundNumber, Long saleId, String receiptNumber, Long userId,
                                 String userName, String reason, PaymentMethod method, BigDecimal total,
                                 BigDecimal taxTotal, Instant createdAt, List<RefundItemResponse> items) {}

    public record SaleDetail(Long id, String receiptNumber, Instant createdAt, Long cashierId, String cashierName,
                             Long customerId, String customerName, SaleStatus status, boolean pricesIncludeTax,
                             BigDecimal subtotal, BigDecimal discountTotal, BigDecimal taxTotal, BigDecimal total,
                             BigDecimal amountPaid, BigDecimal amountTendered, BigDecimal changeDue,
                             BigDecimal refundedTotal, String note, List<SaleItemResponse> items,
                             List<PaymentResponse> payments, List<RefundResponse> refunds,
                             BusinessDtos.BusinessResponse business, SaleKind kind, LocalDate dueDate,
                             Map<String, Object> branch, Map<String, Object> customer) {}
}
