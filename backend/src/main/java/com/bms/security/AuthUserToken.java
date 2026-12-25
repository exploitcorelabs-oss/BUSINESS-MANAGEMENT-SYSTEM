package com.bms.security;

import org.springframework.security.authentication.AbstractAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.jwt.Jwt;

import java.util.ArrayList;
import java.util.List;

public class AuthUserToken extends AbstractAuthenticationToken {
    private final AuthUser user;
    private final Jwt jwt;

    public AuthUserToken(AuthUser user, Jwt jwt) {
        super(authorities(user));
        this.user = user;
        this.jwt = jwt;
        setAuthenticated(true);
    }

    private static List<SimpleGrantedAuthority> authorities(AuthUser user) {
        List<SimpleGrantedAuthority> list = new ArrayList<>();
        list.add(new SimpleGrantedAuthority(user.role().authority()));
        user.permissions().forEach(p -> list.add(new SimpleGrantedAuthority(p.name())));
        return list;
    }

    @Override public Object getCredentials() { return jwt; }
    @Override public AuthUser getPrincipal() { return user; }
}
