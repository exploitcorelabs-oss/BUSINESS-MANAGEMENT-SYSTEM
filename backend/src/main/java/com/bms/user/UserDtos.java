package com.bms.user;

import com.bms.business.BusinessDtos;
import com.bms.security.Role;
import jakarta.validation.constraints.*;

import java.time.Instant;

public final class UserDtos {
    private UserDtos() {}

    /** Interface languages the app is translated into. */
    public static final String LANGUAGES = "en|sw";

    public record UserResponse(Long id, String email, String fullName, Role role, boolean active,
                               Instant lastLoginAt, Instant createdAt, String language) {
        public static UserResponse from(AppUser u) {
            return new UserResponse(u.getId(), u.getEmail(), u.getFullName(), u.getRole(), u.isActive(),
                    u.getLastLoginAt(), u.getCreatedAt(), u.getLanguage());
        }
    }

    public record RegisterRequest(
            @NotBlank @Size(max = 200) String businessName,
            @NotBlank @Pattern(regexp = "[A-Z]{3}", message = "must be a 3-letter ISO currency code") String currency,
            @NotBlank @Size(max = 64) String timezone,
            @NotBlank @Size(max = 150) String ownerName,
            @NotBlank @Email @Size(max = 254) String email,
            @NotBlank @Size(min = 8, max = 72, message = "must be 8 to 72 characters") String password,
            @Pattern(regexp = LANGUAGES, message = "must be en or sw") String language) {}

    public record LoginRequest(@NotBlank @Email String email, @NotBlank String password) {}

    public record LoginResponse(String token, Instant expiresAt, UserResponse user,
                                BusinessDtos.BusinessResponse business) {}

    public record MeResponse(UserResponse user, BusinessDtos.BusinessResponse business) {}

    public record CreateUserRequest(
            @NotBlank @Size(max = 150) String fullName,
            @NotBlank @Email @Size(max = 254) String email,
            @NotNull Role role,
            @NotBlank @Size(min = 8, max = 72, message = "must be 8 to 72 characters") String password) {}

    public record UpdateUserRequest(
            @NotBlank @Size(max = 150) String fullName,
            @NotNull Role role,
            boolean active) {}

    public record ResetPasswordRequest(
            @NotBlank @Size(min = 8, max = 72, message = "must be 8 to 72 characters") String password) {}

    public record LanguageRequest(@NotBlank @Pattern(regexp = LANGUAGES, message = "must be en or sw") String language) {}

    public record ChangePasswordRequest(
            @NotBlank String currentPassword,
            @NotBlank @Size(min = 8, max = 72, message = "must be 8 to 72 characters") String newPassword) {}
}
