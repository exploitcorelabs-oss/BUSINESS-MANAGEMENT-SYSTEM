package com.bms.customer;

import com.bms.audit.AuditService;
import com.bms.common.ApiException;
import com.bms.common.PageResponse;
import com.bms.common.Pages;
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

    public CustomerController(CustomerRepository customers, AuditService audit) {
        this.customers = customers;
        this.audit = audit;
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
        customers.save(c);
        audit.record("CUSTOMER_CREATED", "CUSTOMER", c.getId(), Map.of("name", c.getName()));
        return CustomerDtos.CustomerResponse.from(c);
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAnyRole('OWNER','MANAGER')")
    @Transactional
    public CustomerDtos.CustomerResponse update(@PathVariable Long id, @Valid @RequestBody CustomerDtos.CustomerRequest req) {
        Customer c = find(id);
        apply(c, req);
        audit.record("CUSTOMER_UPDATED", "CUSTOMER", c.getId(), Map.of("name", c.getName()));
        return CustomerDtos.CustomerResponse.from(c);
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
