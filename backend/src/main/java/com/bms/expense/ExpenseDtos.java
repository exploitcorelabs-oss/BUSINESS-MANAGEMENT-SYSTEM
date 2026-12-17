package com.bms.expense;

import jakarta.validation.constraints.*;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

public final class ExpenseDtos {
    private ExpenseDtos() {}

    public enum Method { CASH, CARD, MOBILE_MONEY, BANK }

    /** Suggested categories shown with the ones the business has already used. */
    public static final List<String> DEFAULT_CATEGORIES = List.of("Rent", "Salaries and wages", "Electricity",
            "Water", "Internet and airtime", "Transport", "Fuel", "Repairs and maintenance", "Licences and permits",
            "Taxes", "Bank and mobile money charges", "Marketing", "Packaging", "Security", "Cleaning", "Other");

    public record ExpenseRequest(@NotNull LocalDate expenseDate,
                                 @NotBlank @Size(max = 60) String category,
                                 @Size(max = 300) String description,
                                 @NotNull @DecimalMin("0.01") @Digits(integer = 12, fraction = 2) BigDecimal amount,
                                 @NotNull Method method,
                                 @Size(max = 100) String reference,
                                 @Size(max = 150) String paidTo) {}

    public record VoidRequest(@NotBlank @Size(max = 500) String reason) {}

    public record Expense(Long id, LocalDate expenseDate, String category, String description, BigDecimal amount,
                          Method method, String reference, String paidTo, String userName, boolean voided,
                          String voidReason, String voidedByName, Instant voidedAt, Instant createdAt) {}

    public record CategoryTotal(String category, long count, BigDecimal amount) {}

    public record ExpenseList(List<Expense> content, int page, int size, long totalElements, int totalPages,
                              BigDecimal total, List<CategoryTotal> byCategory) {}
}
