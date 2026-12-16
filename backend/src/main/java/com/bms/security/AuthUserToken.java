package com.bms.security;

import org.springframework.security.authentication.AbstractAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.jwt.Jwt;

import java.util.List;

public class AuthUserToken extends AbstractAuthenticationToken {
    private final AuthUser user;
    private final Jwt jwt;

    public AuthUserToken(AuthUser user, Jwt jwt) {
        super(List.of(new SimpleGrantedAuthority(user.role().authority())));
        this.user = user;
        this.jwt = jwt;
        setAuthenticated(true);
    }

    @Override public Object getCredentials() { return jwt; }
    @Override public AuthUser getPrincipal() { return user; }
}
