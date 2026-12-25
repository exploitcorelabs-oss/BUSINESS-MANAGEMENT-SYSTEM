package com.bms.security;

/**
 * What a role may do. Granted as request authorities, so controllers check them with hasAuthority('…').
 * Business settings, users and roles are not listed: only an owner may change them.
 */
public enum Permission {
    /** The business overview with revenue, profit and cash. */
    DASHBOARD,
    SALES_CREATE, SALES_VIEW_ALL, SALES_REFUND,
    /** Quotations, customer orders and invoices, with negotiated prices. */
    SALES_DOCUMENTS,
    PRODUCTS_MANAGE, COSTS_VIEW, INVENTORY_MANAGE,
    PURCHASING, SUPPLIER_PAYMENTS,
    CUSTOMERS_MANAGE,
    EXPENSES, ACCOUNTING, REPORTS,
    HR, PAYROLL,
    /** See and close other people's cash drawer shifts. */
    SHIFTS_MANAGE,
    AUDIT
}
