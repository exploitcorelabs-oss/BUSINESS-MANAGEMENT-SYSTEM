package com.bms.report;

import com.bms.sale.PaymentMethod;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

public final class ReportDtos {
    private ReportDtos() {}

    public record MethodTotal(PaymentMethod method, long count, BigDecimal amount) {}

    public record ProfitEstimate(BigDecimal estimatedGrossProfit, BigDecimal revenueWithCost,
                                 BigDecimal revenueWithoutCost, String note) {}

    public record Summary(LocalDate from, LocalDate to, String currency, long salesCount, BigDecimal subtotal,
                          BigDecimal discountTotal, BigDecimal taxTotal, BigDecimal salesTotal, long refundCount,
                          BigDecimal refundTotal, BigDecimal refundTaxTotal, BigDecimal netSales,
                          List<MethodTotal> paymentsByMethod, List<MethodTotal> refundsByMethod,
                          List<MethodTotal> netByMethod, ProfitEstimate profit, long lowStockCount,
                          BigDecimal expensesTotal, List<ExpenseCategory> expensesByCategory,
                          BigDecimal estimatedNetProfit, BigDecimal creditCollected, BigDecimal outstandingCredit) {}

    public record ExpenseCategory(String category, BigDecimal amount) {}

    public record ProductSales(Long productId, String productName, String barcode, String category,
                               long quantitySold, long quantityRefunded, BigDecimal salesAmount,
                               BigDecimal refundedAmount, BigDecimal netAmount) {}

    public record DailyTotal(LocalDate day, long salesCount, BigDecimal salesTotal, BigDecimal refundTotal) {}

    public record StockRow(Long productId, String name, String barcode, String category, int stockQuantity,
                           int lowStockThreshold, boolean lowStock, BigDecimal sellingPrice, BigDecimal costPrice,
                           BigDecimal stockCostValue) {}
}
