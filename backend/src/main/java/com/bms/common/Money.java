package com.bms.common;

import java.math.BigDecimal;
import java.math.RoundingMode;

public final class Money {
    public static final int SCALE = 2;
    private static final BigDecimal HUNDRED = BigDecimal.valueOf(100);

    private Money() {}

    public static BigDecimal round(BigDecimal value) {
        return value.setScale(SCALE, RoundingMode.HALF_UP);
    }

    public static BigDecimal zero() {
        return BigDecimal.ZERO.setScale(SCALE);
    }

    public static BigDecimal nz(BigDecimal value) {
        return value == null ? zero() : value;
    }

    /** Tax on a tax-exclusive amount. */
    public static BigDecimal taxOnNet(BigDecimal net, BigDecimal ratePercent) {
        return round(net.multiply(ratePercent).divide(HUNDRED, 10, RoundingMode.HALF_UP));
    }

    /** Tax contained in a tax-inclusive amount. */
    public static BigDecimal taxInGross(BigDecimal gross, BigDecimal ratePercent) {
        if (ratePercent.signum() == 0) return zero();
        BigDecimal divisor = BigDecimal.ONE.add(ratePercent.divide(HUNDRED, 10, RoundingMode.HALF_UP));
        BigDecimal net = gross.divide(divisor, 10, RoundingMode.HALF_UP);
        return round(gross.subtract(net));
    }
}
