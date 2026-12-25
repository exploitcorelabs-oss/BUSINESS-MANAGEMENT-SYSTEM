package com.bms.user;

import com.bms.audit.AuditService;
import com.bms.common.ApiException;
import com.bms.security.CurrentUser;
import com.bms.security.Permission;
import com.bms.security.PermissionService;
import com.bms.security.Role;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** What each role may do in this business. Owners decide, and always keep every right themselves. */
@RestController
@RequestMapping("/api/roles")
@PreAuthorize("hasRole('OWNER')")
public class RoleController {
    private final PermissionService permissions;
    private final AuditService audit;

    public RoleController(PermissionService permissions, AuditService audit) {
        this.permissions = permissions;
        this.audit = audit;
    }

    public record RoleView(Role role, Set<Permission> permissions, Set<Permission> defaults) {}
    public record PermissionsRequest(@NotNull Set<@NotNull Permission> permissions) {}

    @GetMapping
    public List<RoleView> list() {
        return Arrays.stream(Role.values()).map(this::view).toList();
    }

    @PutMapping("/{role}")
    @Transactional
    public RoleView save(@PathVariable Role role, @Valid @RequestBody PermissionsRequest req) {
        if (role == Role.OWNER) throw ApiException.badRequest("OWNER_FIXED", "An owner can always do everything");
        permissions.save(CurrentUser.businessId(), role, req.permissions());
        audit.record("ROLE_PERMISSIONS_CHANGED", "ROLE", null, Map.of("role", role, "permissions", req.permissions().stream().sorted().toList()));
        return view(role);
    }

    private RoleView view(Role role) {
        return new RoleView(role, permissions.of(CurrentUser.businessId(), role), role.defaultPermissions());
    }
}
