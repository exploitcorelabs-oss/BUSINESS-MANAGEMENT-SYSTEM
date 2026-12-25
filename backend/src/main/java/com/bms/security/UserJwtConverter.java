package com.bms.security;

import com.bms.user.AppUser;
import com.bms.user.UserRepository;
import org.springframework.core.convert.converter.Converter;
import org.springframework.security.authentication.AbstractAuthenticationToken;
import org.springframework.security.authentication.DisabledException;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Component;

import java.time.temporal.ChronoUnit;

/** Turns a valid token into the current user, checking the account still exists and is active. */
@Component
public class UserJwtConverter implements Converter<Jwt, AbstractAuthenticationToken> {
    private final UserRepository users;
    private final PermissionService permissions;

    public UserJwtConverter(UserRepository users, PermissionService permissions) {
        this.users = users;
        this.permissions = permissions;
    }

    @Override
    public AbstractAuthenticationToken convert(Jwt jwt) {
        Long userId;
        try {
            userId = Long.valueOf(jwt.getSubject());
        } catch (NumberFormatException e) {
            throw new DisabledException("Invalid token subject");
        }
        AppUser user = users.findById(userId)
                .filter(AppUser::isActive)
                .orElseThrow(() -> new DisabledException("Account is not active"));
        // A password change signs every other device out. Token times are whole seconds.
        if (user.getTokensValidFrom() != null && (jwt.getIssuedAt() == null
                || jwt.getIssuedAt().isBefore(user.getTokensValidFrom().truncatedTo(ChronoUnit.SECONDS)))) {
            throw new DisabledException("Token was issued before the password changed");
        }
        Long businessId = user.getBusiness().getId();
        AuthUser authUser = new AuthUser(user.getId(), businessId, user.getRole(), user.getEmail(),
                user.getFullName(), user.getBranchId(), permissions.of(businessId, user.getRole()));
        return new AuthUserToken(authUser, jwt);
    }
}
