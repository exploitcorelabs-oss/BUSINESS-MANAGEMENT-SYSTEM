package com.bms.user;

import com.bms.security.CurrentUser;
import com.bms.security.Role;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/** Names of the business's staff, for filters such as "sales by cashier". No emails or other account details. */
@RestController
@PreAuthorize("hasAnyAuthority('SALES_VIEW_ALL', 'REPORTS', 'SHIFTS_MANAGE', 'AUDIT', 'HR')")
public class StaffController {
    private final UserRepository users;

    public StaffController(UserRepository users) {
        this.users = users;
    }

    public record StaffMember(Long id, String fullName, Role role, boolean active) {}

    @GetMapping("/api/staff")
    public List<StaffMember> staff() {
        return users.findByBusinessId(CurrentUser.businessId()).stream()
                .map(u -> new StaffMember(u.getId(), u.getFullName(), u.getRole(), u.isActive()))
                .toList();
    }
}
