package com.bms.sale;

import com.bms.common.PageResponse;
import com.bms.common.Pages;
import jakarta.validation.Valid;
import org.springframework.data.domain.Sort;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;

@RestController
@RequestMapping("/api/sales")
public class SaleController {
    private final SaleService service;
    private final SaleViews views;

    public SaleController(SaleService service, SaleViews views) {
        this.service = service;
        this.views = views;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public SaleDtos.SaleDetail create(@Valid @RequestBody SaleDtos.CreateSaleRequest req) {
        Sale sale = service.create(req);
        return views.detail(sale.getId());
    }

    @GetMapping
    public PageResponse<SaleDtos.SaleSummary> search(
            @RequestParam(required = false) String receipt,
            @RequestParam(required = false) SaleKind kind,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
            @RequestParam(required = false) Long cashierId,
            @RequestParam(required = false) Long customerId,
            @RequestParam(required = false) SaleStatus status,
            @RequestParam(required = false) PaymentMethod paymentMethod,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "25") int size) {
        var result = service.search(receipt, kind, from, to, cashierId, customerId, status, paymentMethod,
                Pages.of(page, size, Sort.by(Sort.Direction.DESC, "createdAt", "id")));
        return views.summaries(result);
    }

    @GetMapping("/{id}")
    public SaleDtos.SaleDetail get(@PathVariable Long id) {
        return views.detail(id);
    }

    @PostMapping("/{id}/refunds")
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasAuthority('SALES_REFUND')")
    public SaleDtos.RefundResponse refund(@PathVariable Long id, @Valid @RequestBody SaleDtos.CreateRefundRequest req) {
        Refund refund = service.refund(id, req);
        return views.refund(refund.getId());
    }
}
