package com.bms.user;

import com.bms.audit.AuditService;
import com.bms.business.Business;
import com.bms.business.BusinessDtos;
import com.bms.business.BusinessService;
import com.bms.business.BusinessSetup;
import com.bms.common.ApiException;
import com.bms.mail.MailService;
import com.bms.security.CurrentUser;
import com.bms.security.JwtService;
import com.bms.security.LoginAttemptLimiter;
import com.bms.security.PermissionService;
import com.bms.security.Role;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;

@Service
public class AuthService {

    private final UserRepository users;
    private final PasswordEncoder encoder;
    private final JwtService jwt;
    private final AuditService audit;
    private final LoginAttemptLimiter limiter;
    private final BusinessSetup setup;
    private final PermissionService permissions;
    private final TwoFactorService twoFactor;
    private final AuthTokenService tokens;
    private final MailService mail;
    private final boolean registrationEnabled;
    // Hash of a random value, checked when the email is unknown so response time does not reveal which accounts exist.
    private final String dummyHash;

    public AuthService(UserRepository users, PasswordEncoder encoder, JwtService jwt,
                       AuditService audit, LoginAttemptLimiter limiter, BusinessSetup setup, PermissionService permissions,
                       TwoFactorService twoFactor, AuthTokenService tokens, MailService mail,
                       @Value("${app.registration.enabled}") boolean registrationEnabled) {
        this.users = users;
        this.encoder = encoder;
        this.jwt = jwt;
        this.audit = audit;
        this.limiter = limiter;
        this.setup = setup;
        this.permissions = permissions;
        this.twoFactor = twoFactor;
        this.tokens = tokens;
        this.mail = mail;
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
        if (req.businessType() != null) b.setBusinessType(req.businessType());
        if (req.businessSize() != null) b.setBusinessSize(req.businessSize());
        setup.create(b, req.language());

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
        sendVerification(owner);
        return tokenFor(owner, false);
    }

    @Transactional
    public UserDtos.LoginResponse login(UserDtos.LoginRequest req) {
        String email = req.email().trim();
        if (limiter.isLocked(email)) {
            throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "TOO_MANY_ATTEMPTS",
                    "Too many failed sign-in attempts. Wait 15 minutes and try again.");
        }
        AppUser user = users.findByLogin(email).orElse(null);
        boolean ok = encoder.matches(req.password(), user == null ? dummyHash : user.getPasswordHash());
        if (user == null || !ok || !user.isActive()) {
            limiter.recordFailure(email);
            throw new ApiException(HttpStatus.UNAUTHORIZED, "INVALID_CREDENTIALS", "Email, user name or password is incorrect");
        }
        limiter.recordSuccess(email);
        if (user.isTotpEnabled()) {
            return new UserDtos.LoginResponse(null, null, null, null, null, jwt.issueChallenge(user.getId(), req.remember()));
        }
        user.setLastLoginAt(Instant.now());
        return tokenFor(user, req.remember());
    }

    @Transactional
    public UserDtos.LoginResponse secondStep(UserDtos.SecondStepRequest req) {
        JwtService.Challenge challenge = jwt.readChallenge(req.challenge());
        AppUser user = challenge == null ? null : users.lockById(challenge.userId()).filter(AppUser::isActive).orElse(null);
        if (user == null || !user.isTotpEnabled()) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, "SIGN_IN_AGAIN", "This took too long. Sign in again.");
        }
        String key = "2fa:" + user.getId();
        if (limiter.isLocked(key)) {
            throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "TOO_MANY_ATTEMPTS",
                    "Too many failed sign-in attempts. Wait 15 minutes and try again.");
        }
        if (!twoFactor.accept(user, req.code())) {
            limiter.recordFailure(key);
            throw TwoFactorService.wrongCode();
        }
        limiter.recordSuccess(key);
        user.setLastLoginAt(Instant.now());
        return tokenFor(user, challenge.remember());
    }

    @Transactional
    public void forgotPassword(UserDtos.ForgotPasswordRequest req) {
        requireEmail();
        users.findByEmailIgnoreCase(req.email().trim()).filter(AppUser::isActive).ifPresent(u -> {
            String token = tokens.create(u.getId(), AuthTokenService.Purpose.RESET_PASSWORD, Duration.ofHours(1));
            if (token != null) mail.sendLink("reset", u.getEmail(), u.getFullName(), u.getLanguage(), "/reset-password?token=" + token);
        });
    }

    @Transactional
    public void resetPassword(UserDtos.NewPasswordRequest req) {
        AppUser u = users.findById(tokens.use(req.token(), AuthTokenService.Purpose.RESET_PASSWORD)).orElseThrow();
        setPassword(u, req.password());
        // The link arrived, so the address is theirs.
        if (u.getEmailVerifiedAt() == null) u.setEmailVerifiedAt(Instant.now());
        audit.record(u.getBusiness().getId(), u.getId(), "PASSWORD_RESET_BY_EMAIL", "USER", u.getId(), null);
    }

    @Transactional
    public void verifyEmail(UserDtos.TokenRequest req) {
        AppUser u = users.findById(tokens.use(req.token(), AuthTokenService.Purpose.VERIFY_EMAIL)).orElseThrow();
        u.setEmailVerifiedAt(Instant.now());
        audit.record(u.getBusiness().getId(), u.getId(), "EMAIL_VERIFIED", "USER", u.getId(), null);
    }

    @Transactional
    public void resendVerification() {
        requireEmail();
        AppUser u = users.findById(CurrentUser.get().userId()).orElseThrow(() -> ApiException.notFound("User"));
        if (u.getEmailVerifiedAt() == null) sendVerification(u);
    }

    private void sendVerification(AppUser u) {
        if (!mail.isEnabled()) return;
        String token = tokens.create(u.getId(), AuthTokenService.Purpose.VERIFY_EMAIL, Duration.ofDays(3));
        if (token != null) mail.sendLink("verify", u.getEmail(), u.getFullName(), u.getLanguage(), "/verify-email?token=" + token);
    }

    private void requireEmail() {
        if (!mail.isEnabled()) {
            throw ApiException.badRequest("EMAIL_NOT_SET_UP", "This server cannot send email yet. Ask the business owner to set a new password for you.");
        }
    }

    public boolean isEmailEnabled() {
        return mail.isEnabled();
    }

    /** Saves a new password and refuses tokens issued before now. */
    private void setPassword(AppUser u, String password) {
        u.setPasswordHash(encoder.encode(password));
        u.setTokensValidFrom(Instant.now());
    }

    @Transactional
    public UserDtos.UserResponse updateProfile(UserDtos.ProfileRequest req) {
        AppUser u = users.findById(CurrentUser.get().userId()).orElseThrow(() -> ApiException.notFound("User"));
        u.setFullName(req.fullName().trim());
        UserService.setUsername(users, u, req.username());
        return UserDtos.UserResponse.from(u);
    }

    @Transactional(readOnly = true)
    public UserDtos.MeResponse me() {
        AppUser user = users.findById(CurrentUser.get().userId()).orElseThrow(() -> ApiException.notFound("User"));
        return new UserDtos.MeResponse(UserDtos.UserResponse.from(user),
                BusinessDtos.BusinessResponse.from(user.getBusiness()), CurrentUser.get().permissions());
    }

    @Transactional
    public UserDtos.LoginResponse changePassword(UserDtos.ChangePasswordRequest req) {
        AppUser user = users.findById(CurrentUser.get().userId()).orElseThrow(() -> ApiException.notFound("User"));
        if (!encoder.matches(req.currentPassword(), user.getPasswordHash())) {
            throw ApiException.badRequest("WRONG_PASSWORD", "Current password is incorrect");
        }
        setPassword(user, req.newPassword());
        audit.record("PASSWORD_CHANGED", "USER", user.getId(), null);
        return tokenFor(user, false);
    }

    /** Saves the signed-in user's interface language, so it follows them to other devices. */
    @Transactional
    public UserDtos.UserResponse setLanguage(UserDtos.LanguageRequest req) {
        AppUser user = users.findById(CurrentUser.get().userId()).orElseThrow(() -> ApiException.notFound("User"));
        user.setLanguage(req.language());
        return UserDtos.UserResponse.from(user);
    }

    private UserDtos.LoginResponse tokenFor(AppUser user, boolean remember) {
        JwtService.IssuedToken token = jwt.issue(user.getId(), user.getBusiness().getId(), user.getRole(), remember);
        return new UserDtos.LoginResponse(token.token(), token.expiresAt(), UserDtos.UserResponse.from(user),
                BusinessDtos.BusinessResponse.from(user.getBusiness()),
                permissions.of(user.getBusiness().getId(), user.getRole()), null);
    }
}
