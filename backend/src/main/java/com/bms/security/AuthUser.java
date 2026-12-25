package com.bms.security;

import java.util.Set;

/**
 * The signed-in user, resolved from the database on every request so role changes and deactivation apply at once.
 * branchId is set when the user may work in one branch only.
 */
public record AuthUser(Long userId, Long businessId, Role role, String email, String fullName, Long branchId,
                       Set<Permission> permissions) {
    public boolean isOwner() { return role == Role.OWNER; }

    public boolean can(Permission p) { return permissions.contains(p); }
}
