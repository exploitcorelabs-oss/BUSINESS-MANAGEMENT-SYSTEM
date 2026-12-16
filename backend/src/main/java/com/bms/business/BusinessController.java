package com.bms.business;

import jakarta.validation.Valid;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/business")
public class BusinessController {
    private final BusinessService service;

    public BusinessController(BusinessService service) {
        this.service = service;
    }

    @GetMapping
    public BusinessDtos.BusinessResponse get() {
        return BusinessDtos.BusinessResponse.from(service.current());
    }

    @PutMapping
    @PreAuthorize("hasRole('OWNER')")
    public BusinessDtos.BusinessResponse update(@Valid @RequestBody BusinessDtos.UpdateBusinessRequest req) {
        return BusinessDtos.BusinessResponse.from(service.update(req));
    }
}
