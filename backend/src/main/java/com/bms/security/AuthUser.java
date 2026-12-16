package com.bms.security;

/** The signed-in user, resolved from the database on every request so role changes and deactivation apply at once. */
public record AuthUser(Long userId, Long businessId, Role role, String email, String fullName) {
    public boolean isOwner() { return role == Role.OWNER; }
    public boolean isManagerOrOwner() { return role == Role.OWNER || role == Role.MANAGER; }
}
