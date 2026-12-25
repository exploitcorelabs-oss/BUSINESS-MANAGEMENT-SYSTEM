package com.bms.report;

import com.bms.common.Csv;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

@RestController
@RequestMapping("/api/reports")
@PreAuthorize("hasAuthority('REPORTS')")
public class ReportController {
    private final ReportService reports;

    private final ReportRunner runner;

    public ReportController(ReportService reports, ReportRunner runner) {
        this.runner = runner;
        this.reports = reports;
    }

    @GetMapping("/summary")
    public ReportDtos.Summary summary(@RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
                                      @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return reports.summary(from, to);
    }

    @GetMapping("/sales-by-product")
    public List<ReportDtos.ProductSales> salesByProduct(@RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
                                                        @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return reports.salesByProduct(from, to);
    }

    @GetMapping("/daily")
    public List<ReportDtos.DailyTotal> daily(@RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
                                             @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return reports.daily(from, to);
    }

    @GetMapping("/stock")
    public List<ReportDtos.StockRow> stock(@RequestParam(defaultValue = "false") boolean lowOnly) {
        return reports.stock(lowOnly);
    }

    /** Reports this user may run, by key. */
    @GetMapping("/run")
    public List<String> available() {
        return runner.available();
    }

    @GetMapping("/run/{key}")
    public ReportRunner.Report run(@PathVariable String key, @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
                                   @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return runner.run(key, from, to);
    }

    @GetMapping("/{report}/csv")
    public ResponseEntity<byte[]> csv(@PathVariable String report,
                                      @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
                                      @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
                                      @RequestParam(defaultValue = "false") boolean lowOnly) {
        String csv;
        switch (report) {
            case "summary" -> {
                ReportDtos.Summary s = reports.summary(from, to);
                List<List<?>> rows = new ArrayList<>();
                rows.add(List.of("Sales count", s.salesCount()));
                rows.add(List.of("Subtotal", s.subtotal()));
                rows.add(List.of("Discounts", s.discountTotal()));
                rows.add(List.of("Tax", s.taxTotal()));
                rows.add(List.of("Sales total", s.salesTotal()));
                rows.add(List.of("Refund count", s.refundCount()));
                rows.add(List.of("Refund total", s.refundTotal()));
                rows.add(List.of("Net sales", s.netSales()));
                s.paymentsByMethod().forEach(m -> rows.add(List.of("Payments " + m.method(), m.amount())));
                s.refundsByMethod().forEach(m -> rows.add(List.of("Refunds " + m.method(), m.amount())));
                rows.add(List.of("Estimated gross profit (estimate)", s.profit().estimatedGrossProfit()));
                s.expensesByCategory().forEach(e -> rows.add(List.of("Expenses " + e.category(), e.amount())));
                rows.add(List.of("Expenses total", s.expensesTotal()));
                rows.add(List.of("Estimated net profit (estimate)", s.estimatedNetProfit()));
                rows.add(List.of("Credit repayments collected", s.creditCollected()));
                rows.add(List.of("Owed by customers now", s.outstandingCredit()));
                csv = Csv.write(List.of("Metric (" + s.currency() + ")", "Value"), rows);
            }
            case "sales-by-product" -> csv = Csv.write(
                    List.of("Product", "Barcode", "Category", "Quantity sold", "Quantity refunded", "Sales amount",
                            "Refunded amount", "Net amount"),
                    reports.salesByProduct(from, to).stream().<List<?>>map(r -> List.of(r.productName(),
                            nz(r.barcode()), nz(r.category()), r.quantitySold(), r.quantityRefunded(), r.salesAmount(),
                            r.refundedAmount(), r.netAmount())).toList());
            case "daily" -> csv = Csv.write(List.of("Date", "Sales count", "Sales total", "Refund total"),
                    reports.daily(from, to).stream().<List<?>>map(d -> List.of(d.day(), d.salesCount(),
                            d.salesTotal(), d.refundTotal())).toList());
            case "stock" -> csv = Csv.write(
                    List.of("Product", "Barcode", "Category", "Stock", "Low stock threshold", "Low stock",
                            "Selling price", "Cost price", "Stock value at cost"),
                    reports.stock(lowOnly).stream().<List<?>>map(r -> List.of(r.name(), nz(r.barcode()),
                            nz(r.category()), r.stockQuantity(), r.lowStockThreshold(), r.lowStock() ? "yes" : "no",
                            r.sellingPrice(), nz(r.costPrice()), nz(r.stockCostValue()))).toList());
            default -> {
                return ResponseEntity.notFound().build();
            }
        }
        String name = report + (from != null ? "_" + from : "") + (to != null ? "_" + to : "") + ".csv";
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + name + "\"")
                .contentType(new MediaType("text", "csv", StandardCharsets.UTF_8))
                .body(("﻿" + csv).getBytes(StandardCharsets.UTF_8));
    }

    private static Object nz(Object o) {
        return o == null ? "" : o;
    }
}
