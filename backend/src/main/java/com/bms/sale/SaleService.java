package com.bms.sale;

import com.bms.audit.AuditService;
import com.bms.business.Business;
import com.bms.business.BusinessRepository;
import com.bms.business.BusinessService;
import com.bms.common.ApiException;
import com.bms.common.DateRange;
import com.bms.common.Money;
import com.bms.credit.CreditService;
import com.bms.customer.Customer;
import com.bms.customer.CustomerRepository;
import com.bms.inventory.InventoryService;
import com.bms.inventory.MovementType;
import com.bms.product.Product;
import com.bms.product.ProductRepository;
import com.bms.security.AuthUser;
import com.bms.security.CurrentUser;
import com.bms.shift.ShiftService;
import com.bms.user.UserRepository;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;

@Service
public class SaleService {
    private final SaleRepository sales;
    private final RefundRepository refunds;
    private final ProductRepository products;
    private final CustomerRepository customers;
    private final BusinessRepository businessRepo;
    private final BusinessService businesses;
    private final UserRepository users;
    private final InventoryService inventory;
    private final AuditService audit;
    private final CreditService credit;
    private final ShiftService shifts;

    public SaleService(SaleRepository sales, RefundRepository refunds, ProductRepository products,
                       CustomerRepository customers, BusinessRepository businessRepo, BusinessService businesses,
                       UserRepository users, InventoryService inventory, AuditService audit, CreditService credit,
                       ShiftService shifts) {
        this.credit = credit;
        this.shifts = shifts;
        this.sales = sales;
        this.refunds = refunds;
        this.products = products;
        this.customers = customers;
        this.businessRepo = businessRepo;
        this.businesses = businesses;
        this.users = users;
        this.inventory = inventory;
        this.audit = audit;
    }

    /**
     * Completes a sale. Sale, items, payments, stock deductions and the audit entry are saved in one transaction:
     * any failure rolls all of it back. Repeating a request with the same clientRequestId returns the first sale.
     */
    @Transactional
    public Sale create(SaleDtos.CreateSaleRequest req) {
        AuthUser me = CurrentUser.get();
        // Locking the business row serialises sales per business: receipt numbers stay sequential and the
        // duplicate-submission check below cannot race.
        Business business = businessRepo.findByIdForUpdate(me.businessId())
                .orElseThrow(() -> ApiException.notFound("Business"));
        Optional<Sale> existing = sales.findByBusinessIdAndClientRequestId(me.businessId(), req.clientRequestId());
        if (existing.isPresent()) return existing.get();
        if (business.isRequireOpenShift() && !shifts.hasOpenShift(me.userId())) {
            throw ApiException.badRequest("SHIFT_REQUIRED", "Open a cash drawer shift before making sales");
        }

        Customer customer = null;
        if (req.customerId() != null) {
            customer = customers.findByIdAndBusinessId(req.customerId(), me.businessId())
                    .orElseThrow(() -> ApiException.badRequest("UNKNOWN_CUSTOMER", "The selected customer was not found"));
        }

        // Merge repeated lines for the same product, keeping first-scan order.
        Map<Long, int[]> qty = new LinkedHashMap<>();
        Map<Long, BigDecimal> discounts = new HashMap<>();
        for (SaleDtos.SaleItemRequest item : req.items()) {
            qty.computeIfAbsent(item.productId(), k -> new int[1])[0] += item.quantity();
            BigDecimal d = item.discount() == null ? BigDecimal.ZERO : item.discount();
            discounts.merge(item.productId(), d, BigDecimal::add);
        }
        Map<Long, Product> locked = products.lockAll(me.businessId(), qty.keySet()).stream()
                .collect(Collectors.toMap(Product::getId, Function.identity()));

        Sale sale = new Sale();
        sale.setBusinessId(me.businessId());
        sale.setClientRequestId(req.clientRequestId());
        sale.setCashier(users.getReferenceById(me.userId()));
        sale.setCustomer(customer);
        sale.setStatus(SaleStatus.COMPLETED);
        sale.setPricesIncludeTax(business.isPricesIncludeTax());
        sale.setNote(req.note() == null || req.note().isBlank() ? null : req.note().trim());
        sale.setRefundedTotal(Money.zero());

        BigDecimal subtotal = Money.zero(), discountTotal = Money.zero(), taxTotal = Money.zero(), total = Money.zero();
        int lineNo = 1;
        for (Map.Entry<Long, int[]> e : qty.entrySet()) {
            Product p = locked.get(e.getKey());
            if (p == null) throw ApiException.badRequest("UNKNOWN_PRODUCT", "A product in the sale no longer exists");
            if (!p.isActive()) {
                throw ApiException.badRequest("PRODUCT_ARCHIVED", "\"" + p.getName() + "\" is archived and cannot be sold").withArgs(p.getName());
            }
            int quantity = e.getValue()[0];
            BigDecimal discount = Money.round(discounts.get(p.getId()));
            if (discount.signum() > 0 && !business.isDiscountsEnabled()) {
                throw ApiException.badRequest("DISCOUNTS_DISABLED", "Discounts are turned off for this business");
            }
            BigDecimal gross = Money.round(p.getSellingPrice().multiply(BigDecimal.valueOf(quantity)));
            if (discount.compareTo(gross) > 0) {
                throw ApiException.badRequest("DISCOUNT_TOO_LARGE", "The discount on \"" + p.getName() + "\" is more than its price").withArgs(p.getName());
            }
            BigDecimal net = gross.subtract(discount);
            BigDecimal tax;
            BigDecimal lineTotal;
            if (business.isPricesIncludeTax()) {
                tax = Money.taxInGross(net, p.getTaxRate());
                lineTotal = net;
            } else {
                tax = Money.taxOnNet(net, p.getTaxRate());
                lineTotal = net.add(tax);
            }
            SaleItem item = new SaleItem();
            item.setSale(sale);
            item.setLineNo(lineNo++);
            item.setProductId(p.getId());
            item.setProductName(p.getName());
            item.setBarcode(p.getBarcode());
            item.setCategory(p.getCategory());
            item.setUnitPrice(p.getSellingPrice());
            item.setCostPrice(p.getCostPrice());
            item.setQuantity(quantity);
            item.setDiscountAmount(discount);
            item.setTaxRate(p.getTaxRate());
            item.setTaxAmount(tax);
            item.setLineTotal(lineTotal);
            sale.getItems().add(item);
            subtotal = subtotal.add(gross);
            discountTotal = discountTotal.add(discount);
            taxTotal = taxTotal.add(tax);
            total = total.add(lineTotal);
        }
        if (req.expectedTotal() != null && Money.round(req.expectedTotal()).compareTo(total) != 0) {
            throw new ApiException(HttpStatus.CONFLICT, "PRICE_CHANGED",
                    "Prices changed since the sale was started. The new total is " + total + ". Review the sale and try again.")
                    .withArgs(total.toPlainString());
        }
        sale.setSubtotal(subtotal);
        sale.setDiscountTotal(discountTotal);
        sale.setTaxTotal(taxTotal);
        sale.setTotal(total);
        applyPayments(sale, req.payments(), total);
        BigDecimal onCredit = sale.getPayments().stream().filter(p -> p.getMethod() == PaymentMethod.CREDIT)
                .map(SalePayment::getAmount).reduce(Money.zero(), BigDecimal::add);
        if (onCredit.signum() > 0 && customer == null) {
            throw ApiException.badRequest("CREDIT_NEEDS_CUSTOMER", "Choose the customer before selling on credit");
        }

        sale.setReceiptNumber(business.getReceiptPrefix() + "-" + String.format("%06d", business.getNextReceiptNumber()));
        business.setNextReceiptNumber(business.getNextReceiptNumber() + 1);
        sales.saveAndFlush(sale);

        for (SaleItem item : sale.getItems()) {
            inventory.applyMovement(locked.get(item.getProductId()), -item.getQuantity(), MovementType.SALE, null,
                    sale.getId(), null);
        }
        if (onCredit.signum() > 0) {
            credit.recordCreditSale(customer.getId(), sale.getId(), sale.getReceiptNumber(), onCredit);
        }
        Map<String, Object> details = new LinkedHashMap<>();
        details.put("receiptNumber", sale.getReceiptNumber());
        details.put("total", total);
        details.put("items", sale.getItems().size());
        details.put("payments", sale.getPayments().stream().map(p -> p.getMethod() + " " + p.getAmount()).toList());
        audit.record("SALE_COMPLETED", "SALE", sale.getId(), details);
        return sale;
    }

    /**
     * Records payments. Card and mobile money must not exceed what is due; any excess must come from cash and is
     * returned as change. The amount applied to each payment always adds up exactly to the sale total.
     */
    private void applyPayments(Sale sale, List<SaleDtos.PaymentRequest> requested, BigDecimal total) {
        BigDecimal tendered = Money.zero(), cash = Money.zero();
        for (SaleDtos.PaymentRequest p : requested) {
            tendered = tendered.add(Money.round(p.amount()));
            if (p.method() == PaymentMethod.CASH) cash = cash.add(Money.round(p.amount()));
        }
        if (tendered.compareTo(total) < 0) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "PAYMENT_SHORT",
                    "Payments of " + tendered + " do not cover the total of " + total)
                    .withArgs(tendered.toPlainString(), total.toPlainString());
        }
        BigDecimal nonCash = tendered.subtract(cash);
        if (nonCash.compareTo(total) > 0) {
            throw ApiException.badRequest("OVERPAYMENT", "Card, mobile money and credit payments cannot be more than the amount due");
        }
        BigDecimal change = tendered.subtract(total);
        if (change.signum() > 0 && nonCash.compareTo(total) == 0) {
            throw ApiException.badRequest("OVERPAYMENT", "The other payments already cover the total; remove the cash payment")
                    .withKey("error.OVERPAYMENT_CASH");
        }
        // Take change out of the cash payments, last first.
        BigDecimal changeLeft = change;
        List<SalePayment> built = new ArrayList<>();
        for (int i = requested.size() - 1; i >= 0; i--) {
            SaleDtos.PaymentRequest p = requested.get(i);
            BigDecimal amount = Money.round(p.amount());
            BigDecimal applied = amount;
            if (p.method() == PaymentMethod.CASH && changeLeft.signum() > 0) {
                BigDecimal take = changeLeft.min(amount);
                applied = amount.subtract(take);
                changeLeft = changeLeft.subtract(take);
            }
            if (applied.signum() == 0) continue; // a cash note entirely returned as change adds nothing to the sale
            SalePayment sp = new SalePayment();
            sp.setSale(sale);
            sp.setMethod(p.method());
            sp.setAmount(applied);
            sp.setAmountTendered(amount);
            sp.setReference(p.reference() == null || p.reference().isBlank() ? null : p.reference().trim());
            built.add(0, sp);
        }
        sale.getPayments().addAll(built);
        sale.setAmountTendered(tendered);
        sale.setAmountPaid(built.stream().map(SalePayment::getAmount).reduce(Money.zero(), BigDecimal::add));
        sale.setChangeDue(change);
        if (sale.getAmountPaid().compareTo(total) != 0) {
            throw new IllegalStateException("Applied payments do not match the sale total");
        }
    }

    @Transactional
    public Refund refund(Long saleId, SaleDtos.CreateRefundRequest req) {
        AuthUser me = CurrentUser.get();
        Business business = businessRepo.findByIdForUpdate(me.businessId())
                .orElseThrow(() -> ApiException.notFound("Business"));
        Sale sale = sales.lockById(saleId, me.businessId()).orElseThrow(() -> ApiException.notFound("Sale"));
        if (req.method() == PaymentMethod.CREDIT && sale.getCustomer() == null) {
            throw ApiException.badRequest("CREDIT_NEEDS_CUSTOMER",
                    "Only a sale made to a known customer can be refunded to the customer's account")
                    .withKey("error.CREDIT_NEEDS_CUSTOMER_REFUND");
        }
        Map<Long, SaleItem> itemsById = sale.getItems().stream()
                .collect(Collectors.toMap(SaleItem::getId, Function.identity()));

        Map<Long, SaleDtos.RefundItemRequest> merged = new LinkedHashMap<>();
        for (SaleDtos.RefundItemRequest r : req.items()) {
            if (merged.containsKey(r.saleItemId())) {
                throw ApiException.badRequest("DUPLICATE_LINE", "Each sold item can appear only once in a refund");
            }
            merged.put(r.saleItemId(), r);
        }

        Set<Long> restockProductIds = merged.values().stream().filter(SaleDtos.RefundItemRequest::restock)
                .map(r -> Optional.ofNullable(itemsById.get(r.saleItemId())).map(SaleItem::getProductId).orElse(null))
                .filter(Objects::nonNull).collect(Collectors.toSet());
        Map<Long, Product> locked = restockProductIds.isEmpty() ? Map.of()
                : products.lockAll(me.businessId(), restockProductIds).stream()
                .collect(Collectors.toMap(Product::getId, Function.identity()));

        Refund refund = new Refund();
        refund.setBusinessId(me.businessId());
        refund.setSale(sale);
        refund.setUser(users.getReferenceById(me.userId()));
        refund.setReason(req.reason().trim());
        refund.setMethod(req.method());

        BigDecimal total = Money.zero(), taxTotal = Money.zero();
        for (SaleDtos.RefundItemRequest r : merged.values()) {
            SaleItem item = itemsById.get(r.saleItemId());
            if (item == null) throw ApiException.badRequest("UNKNOWN_LINE", "An item in the refund is not part of this sale");
            int remaining = item.getQuantity() - item.getRefundedQuantity();
            if (r.quantity() > remaining) {
                throw ApiException.badRequest("REFUND_TOO_MANY", "Only " + remaining + " of \"" + item.getProductName()
                        + "\" can still be refunded")
                        .withArgs(String.valueOf(remaining), item.getProductName());
            }
            // Pro-rata share of the line, computed cumulatively so repeated partial refunds never drift by a cent.
            BigDecimal amount = share(item.getLineTotal(), item.getRefundedQuantity() + r.quantity(), item.getQuantity())
                    .subtract(share(item.getLineTotal(), item.getRefundedQuantity(), item.getQuantity()));
            BigDecimal tax = share(item.getTaxAmount(), item.getRefundedQuantity() + r.quantity(), item.getQuantity())
                    .subtract(share(item.getTaxAmount(), item.getRefundedQuantity(), item.getQuantity()));
            item.setRefundedQuantity(item.getRefundedQuantity() + r.quantity());

            RefundItem ri = new RefundItem();
            ri.setRefund(refund);
            ri.setSaleItem(item);
            ri.setProductId(item.getProductId());
            ri.setQuantity(r.quantity());
            ri.setAmount(amount);
            ri.setTaxAmount(tax);
            ri.setRestocked(r.restock());
            refund.getItems().add(ri);
            total = total.add(amount);
            taxTotal = taxTotal.add(tax);
        }
        refund.setTotal(total);
        refund.setTaxTotal(taxTotal);
        refund.setRefundNumber("RF-" + String.format("%06d", business.getNextRefundNumber()));
        business.setNextRefundNumber(business.getNextRefundNumber() + 1);
        refunds.saveAndFlush(refund);

        sale.setRefundedTotal(sale.getRefundedTotal().add(total));
        boolean all = sale.getItems().stream().allMatch(i -> i.getRefundedQuantity() == i.getQuantity());
        sale.setStatus(all ? SaleStatus.REFUNDED : SaleStatus.PARTIALLY_REFUNDED);

        if (req.method() == PaymentMethod.CREDIT) {
            credit.recordRefund(sale.getCustomer().getId(), sale.getId(), refund.getId(), refund.getRefundNumber(), total);
        }
        for (RefundItem ri : refund.getItems()) {
            if (ri.isRestocked()) {
                inventory.applyMovement(locked.get(ri.getProductId()), ri.getQuantity(), MovementType.REFUND,
                        "Returned on " + refund.getRefundNumber(), sale.getId(), refund.getId());
            }
        }
        Map<String, Object> details = new LinkedHashMap<>();
        details.put("refundNumber", refund.getRefundNumber());
        details.put("receiptNumber", sale.getReceiptNumber());
        details.put("total", total);
        details.put("method", req.method());
        details.put("reason", refund.getReason());
        details.put("restockedItems", refund.getItems().stream().filter(RefundItem::isRestocked).count());
        audit.record("REFUND_ISSUED", "SALE", sale.getId(), details);
        return refund;
    }

    private static BigDecimal share(BigDecimal lineAmount, int part, int whole) {
        if (part == whole) return lineAmount;
        return lineAmount.multiply(BigDecimal.valueOf(part)).divide(BigDecimal.valueOf(whole), 2, RoundingMode.HALF_UP);
    }

    @Transactional(readOnly = true)
    public Page<Sale> search(String receipt, LocalDate from, LocalDate to, Long cashierId, Long customerId,
                             SaleStatus status, PaymentMethod method, Pageable pageable) {
        AuthUser me = CurrentUser.get();
        // Cashiers see only the sales they made.
        Long effectiveCashier = me.role() == com.bms.security.Role.CASHIER ? me.userId() : cashierId;
        DateRange range = DateRange.of(from, to, businesses.zone(me.businessId()));
        String like = receipt == null || receipt.isBlank() ? null
                : "%" + receipt.trim().toLowerCase(Locale.ROOT).replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
        return sales.search(me.businessId(), like, effectiveCashier, customerId, status, method,
                range.fromOrMin(), range.toOrMax(), pageable);
    }

    @Transactional(readOnly = true)
    public Sale getVisible(Long id) {
        AuthUser me = CurrentUser.get();
        Sale sale = sales.findByIdAndBusinessId(id, me.businessId()).orElseThrow(() -> ApiException.notFound("Sale"));
        if (me.role() == com.bms.security.Role.CASHIER && !sale.getCashier().getId().equals(me.userId())) {
            throw ApiException.notFound("Sale");
        }
        return sale;
    }
}
