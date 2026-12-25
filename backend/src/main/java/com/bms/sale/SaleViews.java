package com.bms.sale;

import com.bms.business.BusinessDtos;
import com.bms.business.BusinessService;
import com.bms.common.Db;
import com.bms.common.PageResponse;
import org.springframework.data.domain.Page;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.util.*;
import java.util.stream.Collectors;

/** Builds API views of sales inside a read transaction. */
@Component
public class SaleViews {
    private final SaleService sales;
    private final RefundRepository refunds;
    private final SalePaymentRepository payments;
    private final BusinessService businesses;
    private final Db db;

    public SaleViews(SaleService sales, RefundRepository refunds, SalePaymentRepository payments,
                     BusinessService businesses, Db db) {
        this.db = db;
        this.sales = sales;
        this.refunds = refunds;
        this.payments = payments;
        this.businesses = businesses;
    }

    @Transactional(readOnly = true)
    public SaleDtos.SaleDetail detail(Long saleId) {
        Sale s = sales.getVisible(saleId);
        List<SaleDtos.SaleItemResponse> items = s.getItems().stream().map(i -> new SaleDtos.SaleItemResponse(
                i.getId(), i.getLineNo(), i.getProductId(), i.getProductName(), i.getBarcode(), i.getUnitPrice(),
                i.getQuantity(), i.getDiscountAmount(), i.getTaxRate(), i.getTaxAmount(), i.getLineTotal(),
                i.getRefundedQuantity())).toList();
        List<SaleDtos.PaymentResponse> pays = s.getPayments().stream().map(p -> new SaleDtos.PaymentResponse(
                p.getId(), p.getMethod(), p.getAmount(), p.getAmountTendered(), p.getReference())).toList();
        List<SaleDtos.RefundResponse> refundViews = refunds.findBySaleId(s.getId()).stream()
                .map(r -> refundView(r, s)).toList();
        return new SaleDtos.SaleDetail(s.getId(), s.getReceiptNumber(), s.getCreatedAt(), s.getCashier().getId(),
                s.getCashier().getFullName(), s.getCustomer() == null ? null : s.getCustomer().getId(),
                s.getCustomer() == null ? null : s.getCustomer().getName(), s.getStatus(), s.isPricesIncludeTax(),
                s.getSubtotal(), s.getDiscountTotal(), s.getTaxTotal(), s.getTotal(), s.getAmountPaid(),
                s.getAmountTendered(), s.getChangeDue(), s.getRefundedTotal(), s.getNote(), items, pays, refundViews,
                BusinessDtos.BusinessResponse.from(businesses.get(s.getBusinessId())), s.getKind(), s.getDueDate(),
                db.one("select name, address, phone from branches where id = :id", Db.p("id", s.getBranchId()), IllegalStateException::new),
                s.getCustomer() == null ? null : db.one("select name, company, address, phone, email, tax_number from customers where id = :id",
                        Db.p("id", s.getCustomer().getId()), IllegalStateException::new));
    }

    @Transactional(readOnly = true)
    public SaleDtos.RefundResponse refund(Long refundId) {
        Refund r = refunds.findById(refundId).orElseThrow();
        return refundView(r, r.getSale());
    }

    private SaleDtos.RefundResponse refundView(Refund r, Sale s) {
        List<SaleDtos.RefundItemResponse> items = r.getItems().stream().map(i -> new SaleDtos.RefundItemResponse(
                i.getId(), i.getSaleItem().getId(), i.getSaleItem().getProductName(), i.getQuantity(), i.getAmount(),
                i.getTaxAmount(), i.isRestocked())).toList();
        return new SaleDtos.RefundResponse(r.getId(), r.getRefundNumber(), s.getId(), s.getReceiptNumber(),
                r.getUser().getId(), r.getUser().getFullName(), r.getReason(), r.getMethod(), r.getTotal(),
                r.getTaxTotal(), r.getCreatedAt(), items);
    }

    @Transactional(readOnly = true)
    public PageResponse<SaleDtos.SaleSummary> summaries(Page<Sale> page) {
        List<Long> ids = page.getContent().stream().map(Sale::getId).toList();
        Map<Long, List<PaymentMethod>> methods = new HashMap<>();
        if (!ids.isEmpty()) {
            for (SalePayment p : payments.findBySaleIds(ids)) {
                List<PaymentMethod> list = methods.computeIfAbsent(p.getSale().getId(), k -> new ArrayList<>());
                if (!list.contains(p.getMethod())) list.add(p.getMethod());
            }
        }
        return PageResponse.of(page, s -> new SaleDtos.SaleSummary(s.getId(), s.getReceiptNumber(), s.getCreatedAt(),
                s.getCashier().getId(), s.getCashier().getFullName(),
                s.getCustomer() == null ? null : s.getCustomer().getId(),
                s.getCustomer() == null ? null : s.getCustomer().getName(), s.getStatus(), s.getTotal(),
                s.getRefundedTotal(), methods.getOrDefault(s.getId(), List.of()), s.getKind()));
    }
}
