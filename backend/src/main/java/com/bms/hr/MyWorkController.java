package com.bms.hr;

import com.bms.business.BusinessService;
import com.bms.common.ApiException;
import com.bms.common.Db;
import com.bms.security.CurrentUser;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** What anyone may do about their own work: clock in and out, ask for leave, see their payslips. */
@RestController
@RequestMapping("/api/my")
public class MyWorkController {
    private final Db db;
    private final BusinessService businesses;

    public MyWorkController(Db db, BusinessService businesses) {
        this.db = db;
        this.businesses = businesses;
    }

    /** linked is false when no employee record belongs to this login yet. */
    @GetMapping("/work")
    @Transactional(readOnly = true)
    public Map<String, Object> work() {
        Map<String, Object> out = new HashMap<>();
        Map<String, Object> e = employee(false);
        out.put("linked", e != null);
        if (e == null) return out;
        LocalDate today = today();
        var p = Db.p("id", e.get("id"), "today", today, "year", today.withDayOfYear(1));
        out.put("employee", e);
        List<Map<String, Object>> t = db.rows("select status, clock_in, clock_out from attendance where employee_id = :id and work_date = :today", p);
        if (!t.isEmpty()) out.put("today", t.get(0));
        out.put("recent", db.rows("select work_date, status, clock_in, clock_out from attendance where employee_id = :id order by work_date desc limit 14", p));
        out.put("leave", db.rows("select id, type, from_date, to_date, days, reason, status from leave_requests where employee_id = :id order by from_date desc limit 20", p));
        out.put("leaveTaken", db.count("""
                select coalesce(sum(days), 0) from leave_requests where employee_id = :id and type = 'ANNUAL' and status = 'APPROVED' and from_date >= :year
                """, p));
        out.put("payslips", db.rows("""
                select r.period, p.base, p.allowances, p.deductions, p.net, r.paid_at from payslips p join payroll_runs r on r.id = p.run_id
                where p.employee_id = :id and r.status = 'PAID' order by r.period desc limit 12
                """, p));
        return out;
    }

    @PostMapping("/clock-in")
    @Transactional
    public Map<String, Object> clockIn() {
        Map<String, Object> e = employee(true);
        int n = db.update("""
                insert into attendance (business_id, employee_id, work_date, status, clock_in, recorded_by)
                values (:bid, :id, :today, 'PRESENT', now(), :uid)
                on conflict (employee_id, work_date) do update set clock_in = now(),
                    status = case when attendance.status = 'LATE' then 'LATE' else 'PRESENT' end where attendance.clock_in is null
                """, Db.p("bid", CurrentUser.businessId(), "id", e.get("id"), "today", today(), "uid", CurrentUser.get().userId()));
        if (n == 0) throw ApiException.conflict("ALREADY_CLOCKED_IN", "You already clocked in today");
        return work();
    }

    @PostMapping("/clock-out")
    @Transactional
    public Map<String, Object> clockOut() {
        if (db.update("""
                update attendance set clock_out = now() where id = (
                    select id from attendance where employee_id = :id and clock_in is not null and clock_out is null
                      and clock_in > now() - interval '24 hours' order by work_date desc limit 1)
                """, Db.p("id", employee(true).get("id"))) == 0) {
            throw ApiException.conflict("NOT_CLOCKED_IN", "You have not clocked in");
        }
        return work();
    }

    @PostMapping("/leave")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public Map<String, Object> askLeave(@Valid @RequestBody LeaveRequests.LeaveRequest req) {
        return Map.of("id", LeaveRequests.create(db, Db.id(employee(true), "id"), req));
    }

    private Map<String, Object> employee(boolean required) {
        List<Map<String, Object>> found = db.rows("""
                select id, employee_number, full_name, job_title, leave_days from employees where user_id = :uid and business_id = :bid and active
                """, Db.p("uid", CurrentUser.get().userId(), "bid", CurrentUser.businessId()));
        if (!found.isEmpty()) return found.get(0);
        if (required) throw ApiException.badRequest("NO_EMPLOYEE_RECORD", "Your login is not linked to an employee record yet. Ask a manager to link it.");
        return null;
    }

    private LocalDate today() {
        return LocalDate.now(businesses.zone(CurrentUser.businessId()));
    }
}
