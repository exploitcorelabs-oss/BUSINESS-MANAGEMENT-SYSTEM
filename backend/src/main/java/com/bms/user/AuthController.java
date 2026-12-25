package com.bms.user;

import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

@RestController
@RequestMapping("/api/auth")
public class AuthController {
    private final AuthService auth;
    private final TwoFactorService twoFactor;

    public AuthController(AuthService auth, TwoFactorService twoFactor) {
        this.twoFactor = twoFactor;
        this.auth = auth;
    }

    @GetMapping("/config")
    public Map<String, Object> config() {
        return Map.of("registrationEnabled", auth.isRegistrationEnabled(), "emailEnabled", auth.isEmailEnabled());
    }

    @PostMapping("/register")
    @ResponseStatus(HttpStatus.CREATED)
    public UserDtos.LoginResponse register(@Valid @RequestBody UserDtos.RegisterRequest req) {
        return auth.register(req);
    }

    @PostMapping("/login")
    public UserDtos.LoginResponse login(@Valid @RequestBody UserDtos.LoginRequest req) {
        return auth.login(req);
    }

    @GetMapping("/me")
    public UserDtos.MeResponse me() {
        return auth.me();
    }

    @PutMapping("/me/language")
    public UserDtos.UserResponse setLanguage(@Valid @RequestBody UserDtos.LanguageRequest req) {
        return auth.setLanguage(req);
    }

    /** Signs every other device out and returns a new token for this one. */
    @PostMapping("/change-password")
    public UserDtos.LoginResponse changePassword(@Valid @RequestBody UserDtos.ChangePasswordRequest req) {
        return auth.changePassword(req);
    }

    @PutMapping("/me")
    public UserDtos.UserResponse updateProfile(@Valid @RequestBody UserDtos.ProfileRequest req) {
        return auth.updateProfile(req);
    }

    /** Second step of signing in: a code from the authenticator app, or a recovery code. */
    @PostMapping("/login/2fa")
    public UserDtos.LoginResponse secondStep(@Valid @RequestBody UserDtos.SecondStepRequest req) {
        return auth.secondStep(req);
    }

    /** Always answers the same, whether or not the address has an account. */
    @PostMapping("/forgot-password")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void forgotPassword(@Valid @RequestBody UserDtos.ForgotPasswordRequest req) {
        auth.forgotPassword(req);
    }

    @PostMapping("/reset-password")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void resetPassword(@Valid @RequestBody UserDtos.NewPasswordRequest req) {
        auth.resetPassword(req);
    }

    @PostMapping("/verify-email")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void verifyEmail(@Valid @RequestBody UserDtos.TokenRequest req) {
        auth.verifyEmail(req);
    }

    @PostMapping("/resend-verification")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void resendVerification() {
        auth.resendVerification();
    }

    @PostMapping("/2fa/setup")
    public Map<String, String> setupTwoFactor() {
        return twoFactor.setup();
    }

    @PostMapping("/2fa/enable")
    public Map<String, Object> enableTwoFactor(@Valid @RequestBody UserDtos.CodeRequest req) {
        return Map.of("recoveryCodes", twoFactor.enable(req.code()));
    }

    @PostMapping("/2fa/disable")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void disableTwoFactor(@Valid @RequestBody UserDtos.PasswordRequest req) {
        twoFactor.disable(req.password());
    }
}
