package com.bms.credit;

import com.bms.sale.PaymentMethod;
import jakarta.validation.constraints.*;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

public final class CreditDtos {
    private CreditDtos() {}

    public enum LedgerType { CREDIT_SALE, PAYMENT, REFUND, OPENING }

    public record ReceivePaymentRequest(@NotNull PaymentMethod method,
                                        @NotNull @DecimalMin("0.01") @Digits(integer = 12, fraction = 2) BigDecimal amount,
                                        @Size(max = 100) String reference,
                                        @Size(max = 500) String note) {}

    public record OpeningBalanceRequest(@NotNull @DecimalMin("0.01") @Digits(integer = 12, fraction = 2) BigDecimal amount) {}

    public record LedgerEntry(Long id, LedgerType type, BigDecimal amount, BigDecimal balanceAfter, PaymentMethod method,
                              String reference, String note, Long saleId, String receiptNumber, Long refundId,
                              String userName, Instant createdAt) {}

    public record Statement(Long customerId, String customerName, String phone, BigDecimal creditLimit,
                            BigDecimal balance, List<LedgerEntry> entries) {}

    /** What a customer owes, split by how long ago the unpaid credit sales were made (oldest paid off first). */
    public record Debtor(Long customerId, String name, String phone, BigDecimal creditLimit, BigDecimal balance,
                         BigDecimal current, BigDecimal days31to60, BigDecimal days61to90, BigDecimal over90,
                         LocalDate oldestUnpaidDate, Instant lastPaymentAt) {}

    public record DebtorsReport(String currency, BigDecimal totalOwed, BigDecimal current, BigDecimal days31to60,
                                BigDecimal days61to90, BigDecimal over90, List<Debtor> debtors) {}
}
