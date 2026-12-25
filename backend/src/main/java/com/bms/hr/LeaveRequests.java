package com.bms.hr;

import com.bms.common.ApiException;
import com.bms.common.Db;
import com.bms.security.CurrentUser;
import jakarta.validation.constraints.*;

import java.time.DayOfWeek;
import java.time.LocalDate;

/** Creating leave requests, shared by managers and by people asking for their own leave. */
final class LeaveRequests {
    private LeaveRequests() {}

    record LeaveRequest(@NotNull @Pattern(regexp = "ANNUAL|SICK|PARENTAL|UNPAID|OTHER") String type,
                        @NotNull LocalDate fromDate, @NotNull LocalDate toDate, @Size(max = 500) String reason) {}

    static long create(Db db, Long employeeId, LeaveRequest req) {
        if (req.toDate().isBefore(req.fromDate())) {
            throw ApiException.badRequest("INVALID_DATE_RANGE", "The start date must be on or before the end date");
        }
        if (req.toDate().isAfter(req.fromDate().plusYears(1))) {
            throw ApiException.badRequest("LEAVE_TOO_LONG", "Leave can be at most one year");
        }
        var p = Db.p("bid", CurrentUser.businessId(), "employee", employeeId, "type", req.type(), "from", req.fromDate(), "to", req.toDate(),
                "reason", Db.blank(req.reason()));
        if (db.count("""
                select count(*) from leave_requests where employee_id = :employee and status <> 'REJECTED' and from_date <= :to and to_date >= :from
                """, p) > 0) {
            throw ApiException.conflict("LEAVE_OVERLAPS", "There is already leave in these days");
        }
        // Sundays are not counted; it is the one rest day most shops share.
        int days = (int) req.fromDate().datesUntil(req.toDate().plusDays(1)).filter(d -> d.getDayOfWeek() != DayOfWeek.SUNDAY).count();
        return db.insert("""
                insert into leave_requests (business_id, employee_id, type, from_date, to_date, days, reason)
                values (:bid, :employee, :type, :from, :to, :days, :reason)
                """, p.addValue("days", Math.max(days, 1)));
    }
}
