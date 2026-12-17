package com.bms.customer;

import com.bms.audit.AuditService;
import com.bms.common.ApiException;
import com.bms.common.PageResponse;
import com.bms.common.Pages;
import com.bms.credit.CreditDtos;
import com.bms.credit.CreditService;
import com.bms.security.CurrentUser;
import jakarta.validation.Valid;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.util.Locale;
import java.util.Map;

@RestController
@RequestMapping("/api/customers")
public class CustomerController {
    private final CustomerRepository customers;
    private final AuditService audit;
    private final CreditService credit;

    public CustomerController(CustomerRepository customers, AuditService audit, CreditService credit) {
        this.customers = customers;
        this.audit = audit;
        this.credit = credit;
    }

    @GetMapping
    @Transactional(readOnly = true)
    public PageResponse<CustomerDtos.CustomerResponse> search(@RequestParam(required = false) String q,
                                                              @RequestParam(defaultValue = "0") int page,
                                                              @RequestParam(defaultValue = "25") int size) {
        String like = q == null || q.isBlank() ? null
                : "%" + q.trim().toLowerCase(Locale.ROOT).replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
        return PageResponse.of(customers.search(CurrentUser.businessId(), like, Pages.of(page, size, Sort.by("name", "id"))),
                CustomerDtos.CustomerResponse::from);
    }

    @GetMapping("/{id}")
    @Transactional(readOnly = true)
    public CustomerDtos.CustomerResponse get(@PathVariable Long id) {
        return CustomerDtos.CustomerResponse.from(find(id));
    }

    /** Any signed-in user may add a customer, so a cashier can capture one at checkout. */
    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public CustomerDtos.CustomerResponse create(@Valid @RequestBody CustomerDtos.CustomerRequest req) {
        Customer c = new Customer();
        c.setBusinessId(CurrentUser.businessId());
        apply(c, req);
        // Only an owner or manager may allow credit.
        c.setCreditLimit(CurrentUser.get().isManagerOrOwner() ? req.creditLimit() : null);
        customers.save(c);
        Map<String, Object> d = new java.util.LinkedHashMap<>();
        d.put("name", c.getName());
        if (c.getCreditLimit() != null) d.put("creditLimit", c.getCreditLimit());
        audit.record("CUSTOMER_CREATED", "CUSTOMER", c.getId(), d);
        return CustomerDtos.CustomerResponse.from(c);
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAnyRole('OWNER','MANAGER')")
    @Transactional
    public CustomerDtos.CustomerResponse update(@PathVariable Long id, @Valid @RequestBody CustomerDtos.CustomerRequest req) {
        Customer c = find(id);
        java.math.BigDecimal oldLimit = c.getCreditLimit();
        apply(c, req);
        c.setCreditLimit(req.creditLimit());
        Map<String, Object> d = new java.util.LinkedHashMap<>();
        d.put("name", c.getName());
        if (!java.util.Objects.equals(oldLimit, req.creditLimit())) {
            d.put("creditLimitBefore", oldLimit);
            d.put("creditLimitAfter", req.creditLimit());
        }
        audit.record("CUSTOMER_UPDATED", "CUSTOMER", c.getId(), d);
        return CustomerDtos.CustomerResponse.from(c);
    }

    /** Customers who owe money, with how long it has been owed. */
    @GetMapping("/debtors")
    @PreAuthorize("hasAnyRole('OWNER','MANAGER')")
    public CreditDtos.DebtorsReport debtors() {
        return credit.debtors();
    }

    @GetMapping("/{id}/statement")
    public CreditDtos.Statement statement(@PathVariable Long id) {
        return credit.statement(id);
    }

    /** Any signed-in user may take a repayment, so cashiers can collect at the till. */
    @PostMapping("/{id}/payments")
    @ResponseStatus(HttpStatus.CREATED)
    public CreditDtos.LedgerEntry receivePayment(@PathVariable Long id,
                                                 @Valid @RequestBody CreditDtos.ReceivePaymentRequest req) {
        return credit.receivePayment(id, req);
    }

    private Customer find(Long id) {
        return customers.findByIdAndBusinessId(id, CurrentUser.businessId())
                .orElseThrow(() -> ApiException.notFound("Customer"));
    }

    private static void apply(Customer c, CustomerDtos.CustomerRequest req) {
        c.setName(req.name().trim());
        c.setPhone(blank(req.phone()));
        c.setEmail(blank(req.email()));
        c.setNotes(blank(req.notes()));
    }

    private static String blank(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }
}
