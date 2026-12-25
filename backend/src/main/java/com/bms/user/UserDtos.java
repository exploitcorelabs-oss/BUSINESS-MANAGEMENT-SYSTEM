package com.bms.user;

import com.bms.business.BusinessDtos;
import com.bms.security.Permission;
import com.bms.security.Role;
import jakarta.validation.constraints.*;

import java.time.Instant;
import java.util.List;
import java.util.Set;

public final class UserDtos {
    private UserDtos() {}

    /** Interface languages the app is translated into. */
    public static final String LANGUAGES = "en|sw";

    public record UserResponse(Long id, String email, String fullName, Role role, boolean active,
                               Instant lastLoginAt, Instant createdAt, String language, String username,
                               Long branchId, boolean emailVerified, boolean twoFactorEnabled,
                               List<String> mutedNotifications) {
        public static UserResponse from(AppUser u) {
            return new UserResponse(u.getId(), u.getEmail(), u.getFullName(), u.getRole(), u.isActive(),
                    u.getLastLoginAt(), u.getCreatedAt(), u.getLanguage(), u.getUsername(), u.getBranchId(),
                    u.getEmailVerifiedAt() != null, u.isTotpEnabled(),
                    u.getMutedNotifications().isEmpty() ? List.of() : List.of(u.getMutedNotifications().split(",")));
        }
    }

    public record RegisterRequest(
            @NotBlank @Size(max = 200) String businessName,
            @NotBlank @Pattern(regexp = "[A-Z]{3}", message = "must be a 3-letter ISO currency code") String currency,
            @NotBlank @Size(max = 64) String timezone,
            @NotBlank @Size(max = 150) String ownerName,
            @NotBlank @Email @Size(max = 254) String email,
            @NotBlank @Size(min = 8, max = 72, message = "must be 8 to 72 characters") String password,
            @Pattern(regexp = LANGUAGES, message = "must be en or sw") String language,
            @Pattern(regexp = BusinessDtos.BUSINESS_TYPES) String businessType,
            @Pattern(regexp = BusinessDtos.BUSINESS_SIZES) String businessSize) {}

    /** email also takes a user name. */
    public record LoginRequest(@NotBlank @Size(max = 254) String email, @NotBlank String password, boolean remember) {}

    public record SecondStepRequest(@NotBlank String challenge, @NotBlank @Size(max = 20) String code) {}

    public static final String USERNAME = "[A-Za-z0-9][A-Za-z0-9._-]{2,39}";
    public static final String USERNAME_MESSAGE = "must be 3 to 40 letters, digits, dots, dashes or underscores";

    public record ProfileRequest(@NotBlank @Size(max = 150) String fullName,
                                 @Pattern(regexp = USERNAME, message = USERNAME_MESSAGE) String username) {}

    public record CodeRequest(@NotBlank @Size(max = 20) String code) {}

    public record PasswordRequest(@NotBlank String password) {}

    public record ForgotPasswordRequest(@NotBlank @Email String email) {}

    public record TokenRequest(@NotBlank @Size(max = 100) String token) {}

    public record NewPasswordRequest(@NotBlank @Size(max = 100) String token,
                                     @NotBlank @Size(min = 8, max = 72, message = "must be 8 to 72 characters") String password) {}

    /** Either a token, or, when two-step sign-in is on, a challenge to answer with a code. */
    public record LoginResponse(String token, Instant expiresAt, UserResponse user, BusinessDtos.BusinessResponse business,
                                Set<Permission> permissions, String challenge) {}

    public record MeResponse(UserResponse user, BusinessDtos.BusinessResponse business, Set<Permission> permissions) {}

    public record CreateUserRequest(
            @NotBlank @Size(max = 150) String fullName,
            @NotBlank @Email @Size(max = 254) String email,
            @NotNull Role role,
            @NotBlank @Size(min = 8, max = 72, message = "must be 8 to 72 characters") String password,
            @Pattern(regexp = USERNAME, message = USERNAME_MESSAGE) String username,
            Long branchId) {}

    public record UpdateUserRequest(
            @NotBlank @Size(max = 150) String fullName,
            @NotNull Role role,
            boolean active,
            @Pattern(regexp = USERNAME, message = USERNAME_MESSAGE) String username,
            Long branchId) {}

    public record ResetPasswordRequest(
            @NotBlank @Size(min = 8, max = 72, message = "must be 8 to 72 characters") String password) {}

    public record LanguageRequest(@NotBlank @Pattern(regexp = LANGUAGES, message = "must be en or sw") String language) {}

    public record ChangePasswordRequest(
            @NotBlank String currentPassword,
            @NotBlank @Size(min = 8, max = 72, message = "must be 8 to 72 characters") String newPassword) {}
}
