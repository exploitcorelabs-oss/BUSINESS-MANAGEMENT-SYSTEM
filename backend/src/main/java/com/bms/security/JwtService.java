package com.bms.security;

import com.nimbusds.jose.jwk.source.ImmutableSecret;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.*;
import org.springframework.stereotype.Service;

import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.temporal.ChronoUnit;

@Service
public class JwtService {
    private static final String CHALLENGE = "2fa:";

    private final JwtEncoder encoder;
    private final JwtDecoder decoder;
    private final long ttlMinutes;

    public JwtService(JwtProperties props) {
        byte[] bytes = props.secret().getBytes(StandardCharsets.UTF_8);
        if (bytes.length < 32) {
            throw new IllegalStateException("app.jwt.secret (JWT_SECRET) must be at least 32 bytes");
        }
        SecretKey key = new SecretKeySpec(bytes, "HmacSHA256");
        this.encoder = new NimbusJwtEncoder(new ImmutableSecret<>(key));
        this.decoder = NimbusJwtDecoder.withSecretKey(key).macAlgorithm(MacAlgorithm.HS256).build();
        this.ttlMinutes = props.ttlMinutes();
    }

    public JwtDecoder decoder() { return decoder; }

    /** remember keeps the user signed in for 30 days instead of the normal session length. */
    public IssuedToken issue(Long userId, Long businessId, Role role, boolean remember) {
        Instant now = Instant.now();
        Instant expires = remember ? now.plus(30, ChronoUnit.DAYS) : now.plus(ttlMinutes, ChronoUnit.MINUTES);
        JwtClaimsSet claims = JwtClaimsSet.builder()
                .issuer("bms")
                .subject(String.valueOf(userId))
                .issuedAt(now)
                .expiresAt(expires)
                .claim("bid", businessId)
                .claim("role", role.name())
                .build();
        return encode(claims, expires);
    }

    /**
     * Proof that the password was right, exchanged for a real token with the second step. Its subject is not a user
     * id, so it is refused everywhere else.
     */
    public String issueChallenge(Long userId, boolean remember) {
        Instant now = Instant.now();
        Instant expires = now.plus(5, ChronoUnit.MINUTES);
        return encode(JwtClaimsSet.builder().issuer("bms").subject(CHALLENGE + userId).issuedAt(now).expiresAt(expires)
                .claim("remember", remember).build(), expires).token();
    }

    public record Challenge(Long userId, boolean remember) {}

    /** The challenge in a token, or null when it is not a valid one. */
    public Challenge readChallenge(String token) {
        try {
            Jwt jwt = decoder.decode(token);
            if (!jwt.getSubject().startsWith(CHALLENGE)) return null;
            return new Challenge(Long.valueOf(jwt.getSubject().substring(CHALLENGE.length())), Boolean.TRUE.equals(jwt.getClaim("remember")));
        } catch (JwtException e) {
            return null;
        }
    }

    private IssuedToken encode(JwtClaimsSet claims, Instant expires) {
        JwsHeader header = JwsHeader.with(MacAlgorithm.HS256).build();
        String token = encoder.encode(JwtEncoderParameters.from(header, claims)).getTokenValue();
        return new IssuedToken(token, expires);
    }

    public record IssuedToken(String token, Instant expiresAt) {}
}
