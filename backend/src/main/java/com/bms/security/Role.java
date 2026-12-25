package com.bms.security;

import java.util.EnumSet;
import java.util.Set;

import static com.bms.security.Permission.*;

/** Job roles. The owner can change what each role may do, except for the owner role itself. */
public enum Role {
    OWNER(EnumSet.allOf(Permission.class)),
    MANAGER(EnumSet.complementOf(EnumSet.of(ACCOUNTING, PAYROLL, AUDIT))),
    CASHIER(EnumSet.of(SALES_CREATE)),
    SALESPERSON(EnumSet.of(SALES_CREATE, SALES_DOCUMENTS, CUSTOMERS_MANAGE)),
    STOCK_KEEPER(EnumSet.of(PRODUCTS_MANAGE, COSTS_VIEW, INVENTORY_MANAGE, PURCHASING)),
    ACCOUNTANT(EnumSet.of(DASHBOARD, SALES_VIEW_ALL, COSTS_VIEW, CUSTOMERS_MANAGE, PURCHASING, SUPPLIER_PAYMENTS,
            EXPENSES, ACCOUNTING, REPORTS, PAYROLL, SHIFTS_MANAGE));

    private final Set<Permission> defaults;

    Role(Set<Permission> defaults) {
        this.defaults = defaults;
    }

    public Set<Permission> defaultPermissions() {
        return EnumSet.copyOf(defaults);
    }

    public String authority() {
        return "ROLE_" + name();
    }
}
