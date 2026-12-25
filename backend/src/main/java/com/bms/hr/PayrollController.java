package com.bms.hr;

import com.bms.accounting.LedgerService;
import com.bms.accounting.PostingService;
import com.bms.audit.AuditService;
import com.bms.branch.BranchContext;
import com.bms.business.BusinessService;
import com.bms.common.ApiException;
import com.bms.common.Db;
import com.bms.common.Money;
import com.bms.security.CurrentUser;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.List;
import java.util.Map;

/**
 * Monthly payroll. A run starts as a draft with everyone's base salary; allowances and deductions are typed in, and
 * paying it posts the whole run to the ledger. Statutory rates differ by country, so none are worked out here.
 */
@RestController
@RequestMapping("/api/hr/payroll")
@PreAuthorize("hasAuthority('PAYROLL')")
public class PayrollController {
    private final Db db;
    private final LedgerService ledger;
    private final PostingService postings;
    private final BranchContext branches;
    private final BusinessService businesses;
    private final AuditService audit;

    public PayrollController(Db db, LedgerService ledger, PostingService postings, BranchContext branches, BusinessService businesses, AuditService audit) {
        this.db = db;
        this.ledger = ledger;
        this.postings = postings;
        this.branches = branches;
        this.businesses = businesses;
        this.audit = audit;
    }

    public record RunRequest(@NotNull @Pattern(regexp = "\\d{4}-(0[1-9]|1[0-2])", message = "must be a month such as 2026-01") String month) {}
    public record SlipRequest(@NotNull @DecimalMin("0.00") @Digits(integer = 12, fraction = 2) BigDecimal base,
                              @NotNull @DecimalMin("0.00") @Digits(integer = 12, fraction = 2) BigDecimal allowances,
                              @NotNull @DecimalMin("0.00") @Digits(integer = 12, fraction = 2) BigDecimal deductions, @Size(max = 300) String note) {}
    public record PayRequest(@NotNull Long accountId) {}

    @GetMapping
    @Transactional(readOnly = true)
    public List<Map<String, Object>> runs() {
        return db.rows("""
                select r.id, r.period, r.status, r.paid_at, a.name as account_name, count(p.id) as employees, coalesce(sum(p.base + p.allowances), 0) as gross,
                       coalesce(sum(p.deductions), 0) as deductions, coalesce(sum(p.net), 0) as net
                from payroll_runs r left join payslips p on p.run_id = r.id left join accounts a on a.id = r.account_id
                where r.business_id = :bid group by r.id, a.name order by r.period desc limit 60
                """, Db.p("bid", CurrentUser.businessId()));
    }

    @GetMapping("/{id}")
    @Transactional(readOnly = true)
    public Map<String, Object> run(@PathVariable Long id) {
        Map<String, Object> r = find(id, false);
        r.put("slips", db.rows("""
                select p.id, p.employee_id, e.full_name, e.employee_number, e.job_title, p.base, p.allowances, p.deductions, p.net, p.note
                from payslips p join employees e on e.id = p.employee_id where p.run_id = :id order by lower(e.full_name)
                """, Db.p("id", id)));
        return r;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public Map<String, Object> start(@Valid @RequestBody RunRequest req) {
        LocalDate period = YearMonth.parse(req.month()).atDay(1);
        var p = Db.p("bid", CurrentUser.businessId(), "period", period, "end", period.plusMonths(1), "uid", CurrentUser.get().userId());
        if (db.count("select count(*) from payroll_runs where business_id = :bid and period = :period", p) > 0) {
            throw ApiException.conflict("PAYROLL_EXISTS", "Payroll for this month already exists");
        }
        long id = db.insert("insert into payroll_runs (business_id, period, created_by) values (:bid, :period, :uid)", p);
        int n = db.update("""
                insert into payslips (run_id, employee_id, base, net)
                select :id, id, base_salary, base_salary from employees
                where business_id = :bid and active and (hire_date is null or hire_date < :end)
                """, p.addValue("id", id));
        if (n == 0) throw ApiException.badRequest("NO_EMPLOYEES", "Add employees before running payroll");
        audit.record("PAYROLL_STARTED", "PAYROLL", id, Map.of("month", req.month(), "employees", n));
        return run(id);
    }

    @PutMapping("/{id}/slips/{slipId}")
    @Transactional
    public Map<String, Object> updateSlip(@PathVariable Long id, @PathVariable Long slipId, @Valid @RequestBody SlipRequest req) {
        draft(id);
        BigDecimal net = Money.round(req.base().add(req.allowances()).subtract(req.deductions()));
        if (net.signum() < 0) throw ApiException.badRequest("DEDUCTIONS_TOO_LARGE", "Deductions are more than the pay");
        if (db.update("update payslips set base = :base, allowances = :allowances, deductions = :deductions, net = :net, note = :note where id = :slip and run_id = :id",
                Db.p("base", req.base(), "allowances", req.allowances(), "deductions", req.deductions(), "net", net, "note", Db.blank(req.note()),
                        "slip", slipId, "id", id)) == 0) {
            throw ApiException.notFound("Payslip");
        }
        return run(id);
    }

    /** Leaves someone out of a draft run. */
    @DeleteMapping("/{id}/slips/{slipId}")
    @Transactional
    public Map<String, Object> removeSlip(@PathVariable Long id, @PathVariable Long slipId) {
        draft(id);
        db.update("delete from payslips where id = :slip and run_id = :id", Db.p("slip", slipId, "id", id));
        return run(id);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    public void discard(@PathVariable Long id) {
        Map<String, Object> r = draft(id);
        db.update("delete from payroll_runs where id = :id", Db.p("id", id));
        audit.record("PAYROLL_DISCARDED", "PAYROLL", id, Map.of("month", String.valueOf(r.get("period"))));
    }

    @PostMapping("/{id}/pay")
    @Transactional
    public Map<String, Object> pay(@PathVariable Long id, @Valid @RequestBody PayRequest req) {
        Map<String, Object> r = draft(id);
        Long bid = CurrentUser.businessId();
        if (db.count("select count(*) from payslips where run_id = :id", Db.p("id", id)) == 0) {
            throw ApiException.badRequest("NO_EMPLOYEES", "Add employees before running payroll");
        }
        db.update("update payroll_runs set status = 'PAID', paid_at = now(), account_id = :account where id = :id",
                Db.p("account", ledger.moneyAccount(bid, req.accountId()), "id", id));
        postings.payroll(id, LocalDate.now(businesses.zone(bid)), branches.current(), CurrentUser.get().userId());
        audit.record("PAYROLL_PAID", "PAYROLL", id, Map.of("month", String.valueOf(r.get("period"))));
        return run(id);
    }

    private Map<String, Object> draft(Long id) {
        Map<String, Object> r = find(id, true);
        if (!r.get("status").equals("DRAFT")) throw ApiException.conflict("PAYROLL_PAID", "This payroll is already paid");
        return r;
    }

    private Map<String, Object> find(Long id, boolean lock) {
        return db.one("select id, period, status, paid_at, account_id from payroll_runs where id = :id and business_id = :bid" + (lock ? " for update" : ""),
                Db.p("id", id, "bid", CurrentUser.businessId()), () -> ApiException.notFound("Payroll"));
    }
}
