package com.bms.sale;

import com.bms.common.Money;

import java.math.BigDecimal;

/** Works out one line of a sale, quotation or order, so all of them round the same way. */
public record LineMath(BigDecimal gross, BigDecimal discount, BigDecimal tax, BigDecimal total) {
    public static LineMath of(BigDecimal unitPrice, int quantity, BigDecimal discount, BigDecimal taxRate, boolean pricesIncludeTax) {
        BigDecimal gross = Money.round(unitPrice.multiply(BigDecimal.valueOf(quantity)));
        BigDecimal net = gross.subtract(discount);
        if (pricesIncludeTax) return new LineMath(gross, discount, Money.taxInGross(net, taxRate), net);
        BigDecimal tax = Money.taxOnNet(net, taxRate);
        return new LineMath(gross, discount, tax, net.add(tax));
    }
}
