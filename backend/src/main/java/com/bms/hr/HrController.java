package com.bms.hr;

import com.bms.audit.AuditService;
import com.bms.branch.BranchContext;
import com.bms.business.BusinessService;
import com.bms.common.ApiException;
import com.bms.common.Db;
import com.bms.common.Money;
import com.bms.common.PageResponse;
import com.bms.security.AuthUser;
import com.bms.security.CurrentUser;
import com.bms.security.Permission;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

/** Employees, departments, attendance and leave. Salaries are only shown to people who may run payroll. */
@RestController
@RequestMapping("/api/hr")
@PreAuthorize("hasAuthority('HR')")
public class HrController {
    private final Db db;
    private final BranchContext branches;
    private final BusinessService businesses;
    private final AuditService audit;

    public HrController(Db db, BranchContext branches, BusinessService businesses, AuditService audit) {
        this.db = db;
        this.branches = branches;
        this.businesses = businesses;
        this.audit = audit;
    }

    public record DepartmentRequest(@NotBlank @Size(max = 100) String name) {}
    public record EmployeeRequest(@NotBlank @Size(max = 150) String fullName, @Size(max = 50) String phone, @Email @Size(max = 254) String email,
                                  @Size(max = 100) String jobTitle, Long departmentId, Long branchId, Long userId,
                                  @NotNull @Pattern(regexp = "FULL_TIME|PART_TIME|CONTRACT|CASUAL") String employmentType, LocalDate hireDate,
                                  @DecimalMin("0.00") @Digits(integer = 12, fraction = 2) BigDecimal baseSalary,
                                  @NotNull @Min(0) @Max(365) Integer leaveDays, Boolean active) {}
    public record AttendanceLine(@NotNull Long employeeId, @NotNull @Pattern(regexp = "PRESENT|LATE|ABSENT|LEAVE") String status,
                                 @Size(max = 300) String note) {}
    public record AttendanceRequest(@NotNull LocalDate date, @NotEmpty @Size(max = 1000) List<@Valid @NotNull AttendanceLine> lines) {}
    public record DecisionRequest(@NotNull Boolean approve) {}

    // ---------------------------------------------------------------- Departments

    @GetMapping("/departments")
    @PreAuthorize("hasAnyAuthority('HR', 'PAYROLL')")
    @Transactional(readOnly = true)
    public List<Map<String, Object>> departments() {
        return db.rows("""
                select d.id, d.name, (select count(*) from employees e where e.department_id = d.id and e.active) as employees
                from departments d where d.business_id = :bid order by lower(d.name)
                """, Db.p("bid", CurrentUser.businessId()));
    }

    @PostMapping("/departments")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public Map<String, Object> addDepartment(@Valid @RequestBody DepartmentRequest req) {
        var p = Db.p("bid", CurrentUser.businessId(), "name", req.name().trim());
        if (db.count("select count(*) from departments where business_id = :bid and lower(name) = lower(:name)", p) > 0) {
            throw ApiException.conflict("DEPARTMENT_EXISTS", "There is already a department with this name");
        }
        return Map.of("id", db.insert("insert into departments (business_id, name) values (:bid, :name)", p), "name", req.name().trim());
    }

    @DeleteMapping("/departments/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    public void removeDepartment(@PathVariable Long id) {
        var p = Db.p("id", id, "bid", CurrentUser.businessId());
        if (db.count("select count(*) from employees where department_id = :id and business_id = :bid", p) > 0) {
            throw ApiException.conflict("DEPARTMENT_IN_USE", "Move its employees to another department first");
        }
        if (db.update("delete from departments where id = :id and business_id = :bid", p) == 0) throw ApiException.notFound("Department");
    }

    // ---------------------------------------------------------------- Employees

    @GetMapping("/employees")
    @PreAuthorize("hasAnyAuthority('HR', 'PAYROLL')")
    @Transactional(readOnly = true)
    public PageResponse<Map<String, Object>> employees(@RequestParam(required = false) String q, @RequestParam(required = false) Long departmentId,
                                                       @RequestParam(defaultValue = "false") boolean includeInactive,
                                                       @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "50") int size) {
        boolean pay = CurrentUser.get().can(Permission.PAYROLL);
        return db.page("select " + COLUMNS + (pay ? ", e.base_salary" : ""), FROM + """
                where e.business_id = :bid and (cast(:branch as bigint) is null or e.branch_id = :branch) and (:all or e.active)
                  and (cast(:department as bigint) is null or e.department_id = :department)
                  and (cast(:q as varchar) is null or lower(e.full_name) like :q or lower(e.employee_number) like :q or lower(e.job_title) like :q or e.phone like :q)
                """, "e.active desc, lower(e.full_name), e.id", Db.p("bid", CurrentUser.businessId(), "branch", branches.filter(),
                "all", includeInactive, "department", departmentId, "q", Db.like(q)), page, size);
    }

    private static final String COLUMNS = """
            e.id, e.employee_number, e.full_name, e.phone, e.email, e.job_title, e.department_id, d.name as department_name, e.branch_id,
            b.name as branch_name, e.user_id, u.email as user_email, e.employment_type, e.hire_date, e.leave_days, e.active""";
    private static final String FROM = """
            from employees e left join departments d on d.id = e.department_id left join branches b on b.id = e.branch_id
            left join users u on u.id = e.user_id
            """;

    /** An employee with this year's leave and attendance, and what they sold when they have a login. */
    @GetMapping("/employees/{id}")
    @Transactional(readOnly = true)
    public Map<String, Object> employee(@PathVariable Long id) {
        LocalDate today = today();
        var p = own(id).addValue("year", today.withDayOfYear(1)).addValue("month", today.withDayOfMonth(1)).addValue("tz", businesses.current().getTimezone());
        Map<String, Object> e = db.one("select " + COLUMNS + (CurrentUser.get().can(Permission.PAYROLL) ? ", e.base_salary" : "") + " " + FROM
                + " where e.id = :id", p, () -> ApiException.notFound("Employee"));
        e.put("leaveTaken", db.count("""
                select coalesce(sum(days), 0) from leave_requests where employee_id = :id and type = 'ANNUAL' and status = 'APPROVED' and from_date >= :year
                """, p));
        e.put("attendance", db.rows("select status, count(*) as days from attendance where employee_id = :id and work_date >= :month group by status", p));
        e.put("recentAttendance", db.rows("""
                select work_date, status, clock_in, clock_out, note from attendance where employee_id = :id order by work_date desc limit 30
                """, p));
        e.put("leave", db.rows("""
                select id, type, from_date, to_date, days, reason, status from leave_requests where employee_id = :id order by from_date desc limit 20
                """, p));
        if (e.get("userId") != null) {
            e.put("salesThisMonth", db.one("""
                    select count(*) as count, coalesce(sum(total - refunded_total), 0) as total from sales
                    where cashier_id = :user and created_at >= cast(:month as date)::timestamp at time zone :tz
                    """, p.addValue("user", e.get("userId")), IllegalStateException::new));
        }
        return e;
    }

    @PostMapping("/employees")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public Map<String, Object> createEmployee(@Valid @RequestBody EmployeeRequest req) {
        MapSqlParameterSource p = params(req, null);
        p.addValue("number", db.nextNumber(CurrentUser.businessId(), "EMPLOYEE", "EMP"))
                .addValue("salary", mayPay() ? Money.nz(req.baseSalary()) : BigDecimal.ZERO);
        long id = db.insert("""
                insert into employees (business_id, employee_number, full_name, phone, email, job_title, department_id, branch_id, user_id,
                                       employment_type, hire_date, base_salary, leave_days, active)
                values (:bid, :number, :name, :phone, :email, :title, :department, :branch, :user, :type, :hired, :salary, :leave, :active)
                """, p);
        audit.record("EMPLOYEE_ADDED", "EMPLOYEE", id, Map.of("name", req.fullName().trim()));
        return employee(id);
    }

    @PutMapping("/employees/{id}")
    @Transactional
    public Map<String, Object> updateEmployee(@PathVariable Long id, @Valid @RequestBody EmployeeRequest req) {
        own(id);
        db.update("""
                update employees set full_name = :name, phone = :phone, email = :email, job_title = :title, department_id = :department,
                       branch_id = :branch, user_id = :user, employment_type = :type, hire_date = :hired, leave_days = :leave, active = :active,
                       base_salary = coalesce(cast(:salary as numeric), base_salary)
                where id = :id
                """, params(req, id).addValue("id", id).addValue("salary", mayPay() ? req.baseSalary() : null));
        audit.record("EMPLOYEE_UPDATED", "EMPLOYEE", id, Map.of("name", req.fullName().trim()));
        return employee(id);
    }

    private static boolean mayPay() {
        return CurrentUser.get().can(Permission.PAYROLL);
    }

    private MapSqlParameterSource params(EmployeeRequest r, Long selfId) {
        AuthUser me = CurrentUser.get();
        if (r.departmentId() != null) {
            db.one("select id from departments where id = :id and business_id = :bid", Db.p("id", r.departmentId(), "bid", me.businessId()),
                    () -> ApiException.notFound("Department"));
        }
        Long branch = r.branchId() != null ? branches.require(r.branchId()) : me.branchId();
        if (r.userId() != null) {
            db.one("select id from users where id = :id and business_id = :bid", Db.p("id", r.userId(), "bid", me.businessId()), () -> ApiException.notFound("User"));
            if (db.count("select count(*) from employees where user_id = :user and id <> :self", Db.p("user", r.userId(), "self", selfId == null ? 0 : selfId)) > 0) {
                throw ApiException.conflict("LOGIN_TAKEN", "Another employee already uses this login");
            }
        }
        return Db.p("bid", me.businessId(), "name", r.fullName().trim(), "phone", Db.blank(r.phone()), "email", Db.blank(r.email()),
                "title", Db.blank(r.jobTitle()), "department", r.departmentId(), "branch", branch, "user", r.userId(), "type", r.employmentType(),
                "hired", r.hireDate(), "leave", r.leaveDays(), "active", r.active() == null || r.active());
    }

    /** Checks that the user may see an employee, and starts the query parameters with their id. */
    private MapSqlParameterSource own(Long id) {
        var p = Db.p("id", id, "bid", CurrentUser.businessId(), "branch", CurrentUser.get().branchId());
        db.one("select id from employees where id = :id and business_id = :bid and (cast(:branch as bigint) is null or branch_id = :branch)", p,
                () -> ApiException.notFound("Employee"));
        return p;
    }

    // ---------------------------------------------------------------- Attendance

    /** Everyone who works here with their attendance on a day, recorded or not. */
    @GetMapping("/attendance")
    @Transactional(readOnly = true)
    public List<Map<String, Object>> attendance(@RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date) {
        return db.rows("""
                select e.id as employee_id, e.full_name, e.job_title, d.name as department_name, a.status, a.clock_in, a.clock_out, a.note,
                       exists (select 1 from leave_requests l where l.employee_id = e.id and l.status = 'APPROVED'
                               and :date between l.from_date and l.to_date) as on_leave
                from employees e left join departments d on d.id = e.department_id
                left join attendance a on a.employee_id = e.id and a.work_date = :date
                where e.business_id = :bid and e.active and (cast(:branch as bigint) is null or e.branch_id = :branch)
                order by lower(e.full_name)
                """, Db.p("bid", CurrentUser.businessId(), "branch", branches.filter(), "date", date));
    }

    @PutMapping("/attendance")
    @Transactional
    public List<Map<String, Object>> saveAttendance(@Valid @RequestBody AttendanceRequest req) {
        if (req.date().isAfter(today())) throw ApiException.badRequest("FUTURE_DATE", "Attendance cannot be recorded in advance").withKey("error.FUTURE_ATTENDANCE");
        for (AttendanceLine l : req.lines()) {
            own(l.employeeId());
            db.update("""
                    insert into attendance (business_id, employee_id, work_date, status, note, recorded_by)
                    values (:bid, :employee, :date, :status, :note, :uid)
                    on conflict (employee_id, work_date) do update set status = excluded.status, note = excluded.note, recorded_by = excluded.recorded_by
                    """, Db.p("bid", CurrentUser.businessId(), "employee", l.employeeId(), "date", req.date(), "status", l.status(),
                    "note", Db.blank(l.note()), "uid", CurrentUser.get().userId()));
        }
        audit.record("ATTENDANCE_RECORDED", "ATTENDANCE", null, Map.of("date", req.date(), "employees", req.lines().size()));
        return attendance(req.date());
    }

    // ---------------------------------------------------------------- Leave

    @GetMapping("/leave")
    @Transactional(readOnly = true)
    public PageResponse<Map<String, Object>> leave(@RequestParam(required = false) String status,
                                                   @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "25") int size) {
        return db.page("""
                select l.id, l.employee_id, e.full_name, l.type, l.from_date, l.to_date, l.days, l.reason, l.status, l.created_at,
                       u.full_name as decided_by_name, l.decided_at, e.leave_days,
                       (select coalesce(sum(x.days), 0) from leave_requests x where x.employee_id = e.id and x.type = 'ANNUAL' and x.status = 'APPROVED'
                        and extract(year from x.from_date) = extract(year from l.from_date)) as leave_taken
                """, """
                from leave_requests l join employees e on e.id = l.employee_id left join users u on u.id = l.decided_by
                where l.business_id = :bid and (cast(:branch as bigint) is null or e.branch_id = :branch)
                  and (cast(:status as varchar) is null or l.status = :status)
                """, "(l.status = 'PENDING') desc, l.from_date desc, l.id desc", Db.p("bid", CurrentUser.businessId(), "branch", branches.filter(),
                "status", Db.blank(status)), page, size);
    }

    @PostMapping("/employees/{id}/leave")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public Map<String, Object> addLeave(@PathVariable Long id, @Valid @RequestBody LeaveRequests.LeaveRequest req) {
        own(id);
        return Map.of("id", LeaveRequests.create(db, id, req));
    }

    @PostMapping("/leave/{id}/decision")
    @Transactional
    public Map<String, Object> decide(@PathVariable Long id, @Valid @RequestBody DecisionRequest req) {
        Map<String, Object> l = db.one("select employee_id, status from leave_requests where id = :id and business_id = :bid for update",
                Db.p("id", id, "bid", CurrentUser.businessId()), () -> ApiException.notFound("Leave request"));
        own(Db.id(l, "employeeId"));
        if (!l.get("status").equals("PENDING")) throw ApiException.conflict("ALREADY_DECIDED", "This request was already decided");
        String status = req.approve() ? "APPROVED" : "REJECTED";
        db.update("update leave_requests set status = :status, decided_by = :uid, decided_at = now() where id = :id",
                Db.p("status", status, "uid", CurrentUser.get().userId(), "id", id));
        audit.record("LEAVE_" + status, "LEAVE", id, Map.of("employeeId", l.get("employeeId")));
        return Map.of("id", id, "status", status);
    }

    private LocalDate today() {
        return LocalDate.now(businesses.zone(CurrentUser.businessId()));
    }
}
