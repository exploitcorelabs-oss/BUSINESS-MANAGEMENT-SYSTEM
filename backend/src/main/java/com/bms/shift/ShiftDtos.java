package com.bms.shift;

import jakarta.validation.constraints.*;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;

public final class ShiftDtos {
    private ShiftDtos() {}

    public enum MovementType { PAY_IN, PAY_OUT }

    public record OpenRequest(@NotNull @DecimalMin("0.00") @Digits(integer = 12, fraction = 2) BigDecimal openingFloat) {}

    public record MovementRequest(@NotNull MovementType type,
                                  @NotNull @DecimalMin("0.01") @Digits(integer = 12, fraction = 2) BigDecimal amount,
                                  @NotBlank @Size(max = 300) String reason) {}

    public record CloseRequest(@NotNull @DecimalMin("0.00") @Digits(integer = 12, fraction = 2) BigDecimal countedCash,
                               @Size(max = 500) String note) {}

    public record Movement(Long id, MovementType type, BigDecimal amount, String reason, String userName,
                           Instant createdAt) {}

    /** Takings during the shift by the shift's user; cash figures make up the expected drawer amount. */
    public record Takings(long salesCount, BigDecimal cashSales, BigDecimal cardSales, BigDecimal mobileMoneySales, BigDecimal bankSales,
                          BigDecimal creditSales, BigDecimal cashRefunds, BigDecimal cashDebtRepayments,
                          BigDecimal payIns, BigDecimal payOuts) {}

    public record Shift(Long id, Long userId, String userName, String status, BigDecimal openingFloat,
                        Instant openedAt, Instant closedAt, BigDecimal expectedCash, BigDecimal countedCash,
                        BigDecimal variance, String closingNote, String closedByName, Takings takings,
                        List<Movement> movements) {}
}
