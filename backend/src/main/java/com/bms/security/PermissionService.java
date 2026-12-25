package com.bms.security;

import com.bms.common.Db;
import org.springframework.stereotype.Service;

import java.util.*;
import java.util.stream.Collectors;

/** Works out what each role may do in a business: the owner's own choice, or the role's defaults. */
@Service
public class PermissionService {
    private final Db db;

    public PermissionService(Db db) {
        this.db = db;
    }

    public Set<Permission> of(Long businessId, Role role) {
        if (role == Role.OWNER) return role.defaultPermissions();
        List<Map<String, Object>> saved = db.rows(
                "select permissions from role_permissions where business_id = :bid and role = :role",
                Db.p("bid", businessId, "role", role.name()));
        return saved.isEmpty() ? role.defaultPermissions() : parse((String) saved.get(0).get("permissions"));
    }

    public void save(Long businessId, Role role, Set<Permission> permissions) {
        db.update("""
                insert into role_permissions (business_id, role, permissions) values (:bid, :role, :permissions)
                on conflict (business_id, role) do update set permissions = excluded.permissions
                """, Db.p("bid", businessId, "role", role.name(), "permissions",
                permissions.stream().sorted().map(Enum::name).collect(Collectors.joining(","))));
    }

    private static Set<Permission> parse(String s) {
        Set<Permission> set = EnumSet.noneOf(Permission.class);
        for (String name : s.split(",")) {
            if (name.isBlank()) continue;
            try {
                set.add(Permission.valueOf(name));
            } catch (IllegalArgumentException e) {
                // a permission that no longer exists
            }
        }
        return set;
    }
}
