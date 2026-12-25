package com.bms.purchasing;

import com.bms.audit.AuditService;
import com.bms.common.ApiException;
import com.bms.security.CurrentUser;
import jakarta.validation.Valid;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Locale;
import java.util.Map;

@RestController
@RequestMapping("/api/suppliers")
@PreAuthorize("hasAnyAuthority('PURCHASING', 'SUPPLIER_PAYMENTS')")
public class SupplierController {
    private static final String SELECT = """
            select s.*, (select count(*) from purchase_orders o where o.supplier_id = s.id
                         and o.status in ('ORDERED', 'PARTIALLY_RECEIVED')) as open_orders
            from suppliers s
            """;
    private final NamedParameterJdbcTemplate jdbc;
    private final AuditService audit;

    public SupplierController(NamedParameterJdbcTemplate jdbc, AuditService audit) {
        this.jdbc = jdbc;
        this.audit = audit;
    }

    @GetMapping
    @Transactional(readOnly = true)
    public List<PurchasingDtos.Supplier> list(@RequestParam(required = false) String q,
                                              @RequestParam(defaultValue = "false") boolean includeInactive) {
        String like = q == null || q.isBlank() ? null
                : "%" + q.trim().toLowerCase(Locale.ROOT).replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
        return jdbc.query(SELECT + """
                 where s.business_id = :bid and (:all or s.active)
                   and (cast(:q as varchar) is null or lower(s.name) like :q or s.phone like :q
                        or lower(s.contact_person) like :q)
                 order by lower(s.name), s.id
                """, new MapSqlParameterSource("bid", CurrentUser.businessId()).addValue("all", includeInactive)
                .addValue("q", like), (rs, i) -> map(rs));
    }

    @GetMapping("/{id}")
    @Transactional(readOnly = true)
    public PurchasingDtos.Supplier get(@PathVariable Long id) {
        List<PurchasingDtos.Supplier> l = jdbc.query(SELECT + " where s.id = :id and s.business_id = :bid",
                new MapSqlParameterSource("id", id).addValue("bid", CurrentUser.businessId()), (rs, i) -> map(rs));
        if (l.isEmpty()) throw ApiException.notFound("Supplier");
        return l.get(0);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public PurchasingDtos.Supplier create(@Valid @RequestBody PurchasingDtos.SupplierRequest req) {
        Long id = jdbc.queryForObject("""
                insert into suppliers (business_id, name, contact_person, phone, email, address, notes, active, payment_days)
                values (:bid, :name, :contact, :phone, :email, :address, :notes, :active, coalesce(:days, 30)) returning id
                """, params(req).addValue("bid", CurrentUser.businessId()), Long.class);
        audit.record("SUPPLIER_CREATED", "SUPPLIER", id, Map.of("name", req.name().trim()));
        return get(id);
    }

    @PutMapping("/{id}")
    @Transactional
    public PurchasingDtos.Supplier update(@PathVariable Long id, @Valid @RequestBody PurchasingDtos.SupplierRequest req) {
        int n = jdbc.update("""
                update suppliers set name = :name, contact_person = :contact, phone = :phone, email = :email,
                       address = :address, notes = :notes, active = :active,
                       payment_days = coalesce(:days, payment_days), updated_at = now()
                where id = :id and business_id = :bid
                """, params(req).addValue("id", id).addValue("bid", CurrentUser.businessId()));
        if (n == 0) throw ApiException.notFound("Supplier");
        audit.record("SUPPLIER_UPDATED", "SUPPLIER", id, Map.of("name", req.name().trim()));
        return get(id);
    }

    private static MapSqlParameterSource params(PurchasingDtos.SupplierRequest r) {
        return new MapSqlParameterSource("name", r.name().trim()).addValue("contact", blank(r.contactPerson()))
                .addValue("phone", blank(r.phone())).addValue("email", blank(r.email()))
                .addValue("address", blank(r.address())).addValue("notes", blank(r.notes()))
                .addValue("active", r.active() == null || r.active()).addValue("days", r.paymentDays(), java.sql.Types.INTEGER);
    }

    private static PurchasingDtos.Supplier map(java.sql.ResultSet rs) throws java.sql.SQLException {
        return new PurchasingDtos.Supplier(rs.getLong("id"), rs.getString("name"), rs.getString("contact_person"),
                rs.getString("phone"), rs.getString("email"), rs.getString("address"), rs.getString("notes"),
                rs.getBoolean("active"), rs.getLong("open_orders"), rs.getTimestamp("created_at").toInstant(),
                rs.getBigDecimal("balance"), rs.getInt("payment_days"));
    }

    private static String blank(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }
}
