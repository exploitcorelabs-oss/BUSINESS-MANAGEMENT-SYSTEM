package com.bms.user;

import com.bms.audit.AuditService;
import com.bms.common.ApiException;
import com.bms.security.CurrentUser;
import com.bms.security.Totp;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.*;

/** Two-step sign-in with an authenticator app, and recovery codes for when the phone is lost. */
@Service
public class TwoFactorService {
    private static final String ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
    private static final SecureRandom RANDOM = new SecureRandom();

    private final UserRepository users;
    private final PasswordEncoder encoder;
    private final AuditService audit;

    public TwoFactorService(UserRepository users, PasswordEncoder encoder, AuditService audit) {
        this.users = users;
        this.encoder = encoder;
        this.audit = audit;
    }

    /** Starts setup: a new secret that only counts once enable() has seen a code made with it. */
    @Transactional
    public Map<String, String> setup() {
        AppUser u = me();
        if (u.isTotpEnabled()) throw ApiException.conflict("TWO_FACTOR_ON", "Two-step sign-in is already on");
        u.setTotpSecret(Totp.newSecret());
        u.setTotpLastStep(0);
        String issuer = URLEncoder.encode("BMS " + u.getBusiness().getName(), StandardCharsets.UTF_8).replace("+", "%20");
        String label = URLEncoder.encode(u.getEmail(), StandardCharsets.UTF_8);
        return Map.of("secret", u.getTotpSecret(), "uri", "otpauth://totp/" + issuer + ":" + label + "?secret="
                + u.getTotpSecret() + "&issuer=" + issuer);
    }

    /** Turns it on and returns the recovery codes, which are shown this once. */
    @Transactional
    public List<String> enable(String code) {
        AppUser u = me();
        if (u.isTotpEnabled()) throw ApiException.conflict("TWO_FACTOR_ON", "Two-step sign-in is already on");
        if (u.getTotpSecret() == null || !accept(u, code)) throw wrongCode();
        List<String> codes = new ArrayList<>();
        for (int i = 0; i < 8; i++) {
            StringBuilder sb = new StringBuilder();
            for (int j = 0; j < 10; j++) {
                if (j == 5) sb.append('-');
                sb.append(ALPHABET.charAt(RANDOM.nextInt(ALPHABET.length())));
            }
            codes.add(sb.toString());
        }
        u.setRecoveryCodes(String.join(",", codes.stream().map(TwoFactorService::hash).toList()));
        u.setTotpEnabled(true);
        audit.record("TWO_FACTOR_ENABLED", "USER", u.getId(), null);
        return codes;
    }

    @Transactional
    public void disable(String password) {
        AppUser u = me();
        if (!encoder.matches(password, u.getPasswordHash())) {
            throw ApiException.badRequest("WRONG_PASSWORD", "Current password is incorrect");
        }
        clear(u);
        audit.record("TWO_FACTOR_DISABLED", "USER", u.getId(), null);
    }

    static void clear(AppUser u) {
        u.setTotpEnabled(false);
        u.setTotpSecret(null);
        u.setRecoveryCodes(null);
    }

    /** Accepts a code from the app, or uses up a recovery code. */
    boolean accept(AppUser u, String input) {
        String code = input.replaceAll("[\\s-]", "").toUpperCase(Locale.ROOT);
        if (code.matches("\\d{6}")) {
            long step = Totp.verify(u.getTotpSecret(), code, u.getTotpLastStep());
            if (step < 0) return false;
            u.setTotpLastStep(step);
            return true;
        }
        if (u.getRecoveryCodes() == null) return false;
        List<String> left = new ArrayList<>(List.of(u.getRecoveryCodes().split(",")));
        if (!left.remove(hash(code))) return false;
        u.setRecoveryCodes(String.join(",", left));
        return true;
    }

    static ApiException wrongCode() {
        return ApiException.badRequest("WRONG_CODE", "That code is not right. Check the time on your phone and try the newest code.");
    }

    private static String hash(String code) {
        return AuthTokenService.hash(code.replace("-", ""));
    }

    private AppUser me() {
        return users.findById(CurrentUser.get().userId()).orElseThrow(() -> ApiException.notFound("User"));
    }
}
