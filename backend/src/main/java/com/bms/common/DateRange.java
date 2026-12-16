package com.bms.common;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;

/** A [from, to) instant range built from calendar dates in the business timezone; both ends inclusive as dates. */
public record DateRange(Instant from, Instant to) {
    public static DateRange of(LocalDate fromDate, LocalDate toDate, ZoneId zone) {
        Instant from = fromDate == null ? null : fromDate.atStartOfDay(zone).toInstant();
        Instant to = toDate == null ? null : toDate.plusDays(1).atStartOfDay(zone).toInstant();
        if (from != null && to != null && !from.isBefore(to)) {
            throw ApiException.badRequest("INVALID_DATE_RANGE", "The start date must be on or before the end date");
        }
        return new DateRange(from, to);
    }

    /** Effective bounds for SQL, with open ends replaced by far-away instants. */
    public Instant fromOrMin() { return from == null ? Instant.parse("1970-01-01T00:00:00Z") : from; }
    public Instant toOrMax() { return to == null ? Instant.parse("9999-01-01T00:00:00Z") : to; }
}
