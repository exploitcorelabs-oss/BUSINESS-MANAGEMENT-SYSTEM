package com.bms.user;

import com.bms.audit.AuditService;
import com.bms.branch.BranchContext;
import com.bms.business.BusinessRepository;
import com.bms.common.ApiException;
import com.bms.security.AuthUser;
import com.bms.security.CurrentUser;
import com.bms.security.Role;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@Service
public class UserService {
    private final UserRepository users;
    private final BusinessRepository businesses;
    private final PasswordEncoder encoder;
    private final AuditService audit;
    private final BranchContext branches;

    public UserService(UserRepository users, BusinessRepository businesses, PasswordEncoder encoder, AuditService audit,
                       BranchContext branches) {
        this.branches = branches;
        this.users = users;
        this.businesses = businesses;
        this.encoder = encoder;
        this.audit = audit;
    }

    @Transactional(readOnly = true)
    public List<AppUser> list() {
        return users.findByBusinessId(CurrentUser.businessId());
    }

    @Transactional
    public AppUser create(UserDtos.CreateUserRequest req) {
        AuthUser me = CurrentUser.get();
        String email = req.email().trim().toLowerCase();
        if (users.existsByEmailIgnoreCase(email)) {
            throw ApiException.conflict("EMAIL_TAKEN", "An account with this email already exists");
        }
        AppUser u = new AppUser();
        u.setBusiness(businesses.getReferenceById(me.businessId()));
        u.setEmail(email);
        u.setFullName(req.fullName().trim());
        u.setRole(req.role());
        u.setActive(true);
        u.setPasswordHash(encoder.encode(req.password()));
        setUsername(users, u, req.username());
        setBranch(u, req.branchId());
        users.save(u);
        audit.record("USER_CREATED", "USER", u.getId(), Map.of("email", email, "role", req.role()));
        return u;
    }

    @Transactional
    public AppUser update(Long id, UserDtos.UpdateUserRequest req) {
        AuthUser me = CurrentUser.get();
        AppUser u = users.findInBusiness(id, me.businessId()).orElseThrow(() -> ApiException.notFound("User"));
        boolean losesOwner = u.getRole() == Role.OWNER && u.isActive() && (req.role() != Role.OWNER || !req.active());
        if (losesOwner && users.countActiveByRole(me.businessId(), Role.OWNER) <= 1) {
            throw ApiException.badRequest("LAST_OWNER", "The business must keep at least one active owner");
        }
        if (u.getId().equals(me.userId()) && !req.active()) {
            throw ApiException.badRequest("SELF_DEACTIVATE", "You cannot deactivate your own account");
        }
        Map<String, Object> change = new LinkedHashMap<>();
        if (u.getRole() != req.role()) change.put("role", Map.of("from", u.getRole(), "to", req.role()));
        if (u.isActive() != req.active()) change.put("active", Map.of("from", u.isActive(), "to", req.active()));
        if (!u.getFullName().equals(req.fullName().trim())) change.put("fullName", req.fullName().trim());
        u.setFullName(req.fullName().trim());
        u.setRole(req.role());
        u.setActive(req.active());
        setUsername(users, u, req.username());
        if (!java.util.Objects.equals(u.getBranchId(), req.branchId())) change.put("branchId", req.branchId() == null ? "all" : req.branchId());
        setBranch(u, req.branchId());
        if (!change.isEmpty()) {
            audit.record(change.containsKey("role") ? "USER_ROLE_CHANGED" : "USER_UPDATED", "USER", u.getId(), change);
        }
        return u;
    }

    @Transactional
    public void resetPassword(Long id, UserDtos.ResetPasswordRequest req) {
        AuthUser me = CurrentUser.get();
        AppUser u = users.findInBusiness(id, me.businessId()).orElseThrow(() -> ApiException.notFound("User"));
        u.setPasswordHash(encoder.encode(req.password()));
        u.setTokensValidFrom(java.time.Instant.now());
        audit.record("USER_PASSWORD_RESET", "USER", u.getId(), null);
    }

    /** For someone who lost both their phone and their recovery codes. */
    @Transactional
    public void resetTwoFactor(Long id) {
        AppUser u = users.findInBusiness(id, CurrentUser.businessId()).orElseThrow(() -> ApiException.notFound("User"));
        TwoFactorService.clear(u);
        audit.record("TWO_FACTOR_RESET", "USER", u.getId(), null);
    }

    static void setUsername(UserRepository users, AppUser u, String username) {
        String name = username == null || username.isBlank() ? null : username.trim();
        if (name != null && !name.equalsIgnoreCase(u.getUsername()) && users.existsByUsernameIgnoreCase(name)) {
            throw ApiException.conflict("USERNAME_TAKEN", "This user name is taken. Choose another one.");
        }
        u.setUsername(name);
    }

    private void setBranch(AppUser u, Long branchId) {
        if (branchId != null && u.getRole() == Role.OWNER) {
            throw ApiException.badRequest("OWNER_ALL_BRANCHES", "An owner always works in every branch");
        }
        u.setBranchId(branchId == null ? null : branches.exists(branchId, CurrentUser.businessId()));
    }
}
