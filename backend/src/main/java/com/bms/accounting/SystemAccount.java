package com.bms.accounting;

/** Accounts every business starts with. The system posts to them by key, whatever the owner renames them to. */
public enum SystemAccount {
    CASH("1000", "Cash on hand", "ASSET", true),
    BANK("1010", "Bank account", "ASSET", true),
    MOBILE_MONEY("1020", "Mobile money", "ASSET", true),
    CARD("1030", "Card payments to be settled", "ASSET", true),
    RECEIVABLE("1100", "Owed by customers", "ASSET", false),
    INVENTORY("1200", "Stock", "ASSET", false),
    STOCK_IN_TRANSIT("1210", "Stock in transit", "ASSET", false),
    TAX_RECOVERABLE("1300", "Tax paid on purchases", "ASSET", false),
    PAYABLE("2000", "Owed to suppliers", "LIABILITY", false),
    GOODS_NOT_BILLED("2050", "Goods received, not yet invoiced", "LIABILITY", false),
    TAX_PAYABLE("2100", "Tax collected on sales", "LIABILITY", false),
    PAYROLL_DEDUCTIONS("2200", "Payroll deductions to pay over", "LIABILITY", false),
    OPENING_EQUITY("3000", "Opening balances", "EQUITY", false),
    CAPITAL("3100", "Owner's capital", "EQUITY", false),
    DRAWINGS("3200", "Owner's drawings", "EQUITY", false),
    SALES("4000", "Sales", "INCOME", false),
    DISCOUNTS("4010", "Discounts given", "INCOME", false),
    RETURNS("4020", "Sales returns", "INCOME", false),
    OTHER_INCOME("4900", "Other income", "INCOME", false),
    COST_OF_SALES("5000", "Cost of goods sold", "EXPENSE", false),
    STOCK_ADJUSTMENTS("5100", "Stock losses and corrections", "EXPENSE", false),
    COST_CHANGES("5110", "Stock cost changes", "EXPENSE", false),
    CASH_DIFFERENCES("5200", "Cash drawer differences", "EXPENSE", false),
    SALARIES("6000", "Salaries and wages", "EXPENSE", false);

    final String code;
    final String label;
    final String type;
    final boolean money;

    SystemAccount(String code, String label, String type, boolean money) {
        this.code = code;
        this.label = label;
        this.type = type;
        this.money = money;
    }

    /**
     * Accounts that mirror a list kept elsewhere (customers, suppliers, stock). Entries typed in by hand would make
     * the two disagree, so they are refused.
     */
    boolean isControl() {
        return this == RECEIVABLE || this == PAYABLE || this == INVENTORY || this == STOCK_IN_TRANSIT;
    }
}
