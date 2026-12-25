package com.bms.branch;

import com.bms.audit.AuditService;
import com.bms.common.ApiException;
import com.bms.common.Db;
import com.bms.security.AuthUser;
import com.bms.security.CurrentUser;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Locale;
import java.util.Map;

/** Stores and warehouses. Every business has one default branch from the start. */
@RestController
@RequestMapping("/api/branches")
public class BranchController {
    private final Db db;
    private final AuditService audit;

    public BranchController(Db db, AuditService audit) {
        this.db = db;
        this.audit = audit;
    }

    public record BranchRequest(@NotBlank @Size(max = 120) String name,
                                @NotBlank @Size(max = 12) @Pattern(regexp = "[A-Za-z0-9-]+", message = "use letters, digits and dashes only") String code,
                                @NotNull @Pattern(regexp = "STORE|WAREHOUSE") String type,
                                @Size(max = 300) String address,
                                @Size(max = 50) String phone,
                                Boolean active) {}

    /** The branches this user can work in. */
    @GetMapping
    @Transactional(readOnly = true)
    public List<Map<String, Object>> list(@RequestParam(defaultValue = "false") boolean all) {
        AuthUser me = CurrentUser.get();
        // "all" also lists the others, as destinations for a transfer.
        Long only = all ? null : me.branchId();
        return db.rows("""
                select b.id, b.name, b.code, b.type, b.address, b.phone, b.is_default, b.active,
                       (select count(*) from users u where u.branch_id = b.id and u.active) as staff_count
                from branches b
                where b.business_id = :bid and (cast(:only as bigint) is null or b.id = :only)
                order by b.is_default desc, b.active desc, b.name
                """, Db.p("bid", me.businessId(), "only", only));
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasRole('OWNER')")
    @Transactional
    public Map<String, Object> create(@Valid @RequestBody BranchRequest req) {
        Long bid = CurrentUser.businessId();
        ensureCodeFree(req.code(), null);
        long id = db.insert("""
                insert into branches (business_id, name, code, type, address, phone)
                values (:bid, :name, :code, :type, :address, :phone)
                """, params(req).addValue("bid", bid));
        audit.record("BRANCH_CREATED", "BRANCH", id, Map.of("name", req.name().trim(), "type", req.type()));
        return get(id);
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasRole('OWNER')")
    @Transactional
    public Map<String, Object> update(@PathVariable Long id, @Valid @RequestBody BranchRequest req) {
        Map<String, Object> before = get(id);
        boolean active = req.active() == null || req.active();
        if (!active && (Boolean) before.get("isDefault")) {
            throw ApiException.badRequest("DEFAULT_BRANCH", "The main branch cannot be closed");
        }
        if (!active && db.count("select count(*) from branch_stock where branch_id = :id and quantity <> 0", Db.p("id", id)) > 0) {
            throw ApiException.badRequest("BRANCH_HAS_STOCK", "Move the stock out of this branch before closing it");
        }
        ensureCodeFree(req.code(), id);
        db.update("""
                update branches set name = :name, code = :code, type = :type, address = :address, phone = :phone, active = :active
                where id = :id and business_id = :bid
                """, params(req).addValue("id", id).addValue("bid", CurrentUser.businessId()).addValue("active", active));
        audit.record("BRANCH_UPDATED", "BRANCH", id, Map.of("name", req.name().trim(), "active", active));
        return get(id);
    }

    private Map<String, Object> get(Long id) {
        return db.one("select id, name, code, type, address, phone, is_default, active from branches where id = :id and business_id = :bid",
                Db.p("id", id, "bid", CurrentUser.businessId()), () -> ApiException.notFound("Branch"));
    }

    private void ensureCodeFree(String code, Long selfId) {
        if (db.count("select count(*) from branches where business_id = :bid and code = :code and id <> coalesce(cast(:id as bigint), 0)",
                Db.p("bid", CurrentUser.businessId(), "code", code.trim().toUpperCase(Locale.ROOT), "id", selfId)) > 0) {
            throw ApiException.conflict("CODE_TAKEN", "Another branch already uses this code");
        }
    }

    private static org.springframework.jdbc.core.namedparam.MapSqlParameterSource params(BranchRequest r) {
        return Db.p("name", r.name().trim(), "code", r.code().trim().toUpperCase(Locale.ROOT), "type", r.type(),
                "address", Db.blank(r.address()), "phone", Db.blank(r.phone()));
    }
}
