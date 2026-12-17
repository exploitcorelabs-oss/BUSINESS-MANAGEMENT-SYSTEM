package com.bms.user;

import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

@RestController
@RequestMapping("/api/auth")
public class AuthController {
    private final AuthService auth;

    public AuthController(AuthService auth) {
        this.auth = auth;
    }

    @GetMapping("/config")
    public Map<String, Object> config() {
        return Map.of("registrationEnabled", auth.isRegistrationEnabled());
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

    @PostMapping("/change-password")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void changePassword(@Valid @RequestBody UserDtos.ChangePasswordRequest req) {
        auth.changePassword(req);
    }
}
