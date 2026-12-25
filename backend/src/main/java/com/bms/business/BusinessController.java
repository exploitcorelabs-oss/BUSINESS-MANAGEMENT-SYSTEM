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

    /** Switches parts of the system on or off. */
    @PutMapping("/modules")
    @PreAuthorize("hasRole('OWNER')")
    public BusinessDtos.BusinessResponse modules(@Valid @RequestBody BusinessDtos.ModulesRequest req) {
        return BusinessDtos.BusinessResponse.from(service.setModules(req.modules()));
    }

    @PutMapping("/logo")
    @PreAuthorize("hasRole('OWNER')")
    public BusinessDtos.BusinessResponse logo(@Valid @RequestBody BusinessDtos.LogoRequest req) {
        return BusinessDtos.BusinessResponse.from(service.setLogo(req.logo()));
    }

    /** Marks the setup steps as finished, so the owner lands on the dashboard from now on. */
    @PutMapping("/onboarding-completed")
    @PreAuthorize("hasRole('OWNER')")
    public BusinessDtos.BusinessResponse completeOnboarding() {
        return BusinessDtos.BusinessResponse.from(service.completeOnboarding());
    }
}
