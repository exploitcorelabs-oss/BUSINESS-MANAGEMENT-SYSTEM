package com.bms.security;

import com.bms.user.AppUser;
import com.bms.user.UserRepository;
import org.springframework.core.convert.converter.Converter;
import org.springframework.security.authentication.AbstractAuthenticationToken;
import org.springframework.security.authentication.DisabledException;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Component;

/** Turns a valid token into the current user, checking the account still exists and is active. */
@Component
public class UserJwtConverter implements Converter<Jwt, AbstractAuthenticationToken> {
    private final UserRepository users;

    public UserJwtConverter(UserRepository users) {
        this.users = users;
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
        AuthUser authUser = new AuthUser(user.getId(), user.getBusiness().getId(), user.getRole(),
                user.getEmail(), user.getFullName());
        return new AuthUserToken(authUser, jwt);
    }
}
