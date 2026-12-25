package com.bms.module;

import java.util.Arrays;
import java.util.EnumSet;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Parts of the system a business can switch on or off. Turning one off hides it and blocks new records through its
 * API paths; what was recorded stays, and stays readable. Products, customers, sales history, reports and
 * settings are always on.
 */
public enum Module {
    POS("/api/sales", "/api/shifts"),
    INVOICING("/api/sales-documents", "/api/invoices"),
    INVENTORY("/api/inventory", "/api/transfers"),
    PURCHASING("/api/suppliers", "/api/purchase-orders", "/api/bills", "/api/purchase-returns"),
    CRM("/api/activities"),
    EXPENSES("/api/expenses"),
    ACCOUNTING("/api/accounting"),
    HR("/api/hr", "/api/my"),
    BRANCHES("/api/branches");

    private final List<String> paths;

    Module(String... paths) {
        this.paths = List.of(paths);
    }

    public boolean covers(String path) {
        // Refunding an old sale must work even when the till is off.
        if (this == POS && path.endsWith("/refunds")) return false;
        return paths.stream().anyMatch(p -> path.equals(p) || path.startsWith(p + "/"));
    }

    public static Set<Module> parse(String csv) {
        return Arrays.stream(csv.split(",")).filter(s -> !s.isBlank()).map(Module::valueOf)
                .collect(Collectors.toCollection(() -> EnumSet.noneOf(Module.class)));
    }

    public static String format(Set<Module> modules) {
        return modules.stream().sorted().map(Enum::name).collect(Collectors.joining(","));
    }
}
