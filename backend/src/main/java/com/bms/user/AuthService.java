package com.bms.user;

import com.bms.audit.AuditService;
import com.bms.business.Business;
import com.bms.business.BusinessDtos;
import com.bms.business.BusinessRepository;
import com.bms.business.BusinessService;
import com.bms.common.ApiException;
import com.bms.security.CurrentUser;
import com.bms.security.JwtService;
import com.bms.security.LoginAttemptLimiter;
import com.bms.security.Role;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.Map;

@Service
public class AuthService {

    private final UserRepository users;
    private final BusinessRepository businesses;
    private final PasswordEncoder encoder;
    private final JwtService jwt;
    private final AuditService audit;
    private final LoginAttemptLimiter limiter;
    private final boolean registrationEnabled;
    // Hash of a random value, checked when the email is unknown so response time does not reveal which accounts exist.
    private final String dummyHash;

    public AuthService(UserRepository users, BusinessRepository businesses, PasswordEncoder encoder, JwtService jwt,
                       AuditService audit, LoginAttemptLimiter limiter,
                       @Value("${app.registration.enabled}") boolean registrationEnabled) {
        this.users = users;
        this.businesses = businesses;
        this.encoder = encoder;
        this.jwt = jwt;
        this.audit = audit;
        this.limiter = limiter;
        this.registrationEnabled = registrationEnabled;
        this.dummyHash = encoder.encode(java.util.UUID.randomUUID().toString());
    }

    public boolean isRegistrationEnabled() {
        return registrationEnabled;
    }

    @Transactional
    public UserDtos.LoginResponse register(UserDtos.RegisterRequest req) {
        if (!registrationEnabled) {
            throw ApiException.forbidden("Creating new businesses is turned off on this server")
                    .withKey("error.REGISTRATION_DISABLED");
        }
        BusinessService.validateCurrencyAndZone(req.currency(), req.timezone());
        String email = req.email().trim().toLowerCase();
        if (users.existsByEmailIgnoreCase(email)) {
            throw ApiException.conflict("EMAIL_TAKEN", "An account with this email already exists");
        }
        Business b = new Business();
        b.setName(req.businessName().trim());
        b.setCurrency(req.currency());
        b.setTimezone(req.timezone());
        b.setDefaultTaxRate(BigDecimal.ZERO);
        b.setTaxLabel("Tax");
        b.setDiscountsEnabled(true);
        b.setReceiptPrefix("R");
        b.setNextReceiptNumber(1);
        b.setNextRefundNumber(1);
        businesses.save(b);

        AppUser owner = new AppUser();
        owner.setBusiness(b);
        owner.setEmail(email);
        owner.setFullName(req.ownerName().trim());
        owner.setPasswordHash(encoder.encode(req.password()));
        owner.setRole(Role.OWNER);
        owner.setActive(true);
        owner.setLanguage(req.language());
        owner.setLastLoginAt(Instant.now());
        users.save(owner);

        audit.record(b.getId(), owner.getId(), "BUSINESS_CREATED", "BUSINESS", b.getId(), Map.of("name", b.getName()));
        audit.record(b.getId(), owner.getId(), "USER_CREATED", "USER", owner.getId(),
                Map.of("email", email, "role", Role.OWNER));
        return tokenFor(owner);
    }

    @Transactional
    public UserDtos.LoginResponse login(UserDtos.LoginRequest req) {
        String email = req.email().trim();
        if (limiter.isLocked(email)) {
            throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "TOO_MANY_ATTEMPTS",
                    "Too many failed sign-in attempts. Wait 15 minutes and try again.");
        }
        AppUser user = users.findByEmailIgnoreCase(email).orElse(null);
        boolean ok = encoder.matches(req.password(), user == null ? dummyHash : user.getPasswordHash());
        if (user == null || !ok || !user.isActive()) {
            limiter.recordFailure(email);
            throw new ApiException(HttpStatus.UNAUTHORIZED, "INVALID_CREDENTIALS", "Email or password is incorrect");
        }
        limiter.recordSuccess(email);
        user.setLastLoginAt(Instant.now());
        return tokenFor(user);
    }

    @Transactional(readOnly = true)
    public UserDtos.MeResponse me() {
        AppUser user = users.findById(CurrentUser.get().userId()).orElseThrow(() -> ApiException.notFound("User"));
        return new UserDtos.MeResponse(UserDtos.UserResponse.from(user),
                BusinessDtos.BusinessResponse.from(user.getBusiness()));
    }

    @Transactional
    public void changePassword(UserDtos.ChangePasswordRequest req) {
        AppUser user = users.findById(CurrentUser.get().userId()).orElseThrow(() -> ApiException.notFound("User"));
        if (!encoder.matches(req.currentPassword(), user.getPasswordHash())) {
            throw ApiException.badRequest("WRONG_PASSWORD", "Current password is incorrect");
        }
        user.setPasswordHash(encoder.encode(req.newPassword()));
        audit.record("PASSWORD_CHANGED", "USER", user.getId(), null);
    }

    /** Saves the signed-in user's interface language, so it follows them to other devices. */
    @Transactional
    public UserDtos.UserResponse setLanguage(UserDtos.LanguageRequest req) {
        AppUser user = users.findById(CurrentUser.get().userId()).orElseThrow(() -> ApiException.notFound("User"));
        user.setLanguage(req.language());
        return UserDtos.UserResponse.from(user);
    }

    private UserDtos.LoginResponse tokenFor(AppUser user) {
        JwtService.IssuedToken token = jwt.issue(user.getId(), user.getBusiness().getId(), user.getRole());
        return new UserDtos.LoginResponse(token.token(), token.expiresAt(), UserDtos.UserResponse.from(user),
                BusinessDtos.BusinessResponse.from(user.getBusiness()));
    }
}
