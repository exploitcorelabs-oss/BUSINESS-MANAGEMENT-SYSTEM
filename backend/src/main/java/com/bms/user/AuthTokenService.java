package com.bms.user;

import com.bms.common.ApiException;
import com.bms.common.Db;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Duration;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;

/** Single-use links sent by email. Only a hash is stored, so a database copy cannot be used to take over accounts. */
@Service
@Transactional(propagation = Propagation.MANDATORY)
public class AuthTokenService {
    public enum Purpose { RESET_PASSWORD, VERIFY_EMAIL }

    private static final int MAX_PER_HOUR = 3;
    private static final SecureRandom RANDOM = new SecureRandom();

    private final Db db;

    public AuthTokenService(Db db) {
        this.db = db;
    }

    /** A new token, or null when the user already asked for several in the last hour. */
    public String create(Long userId, Purpose purpose, Duration validFor) {
        var p = Db.p("uid", userId, "purpose", purpose.name());
        if (db.count("select count(*) from auth_tokens where user_id = :uid and purpose = :purpose and created_at > now() - interval '1 hour'", p) >= MAX_PER_HOUR) {
            return null;
        }
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        db.insert("""
                insert into auth_tokens (user_id, purpose, token_hash, expires_at)
                values (:uid, :purpose, :hash, now() + make_interval(secs => :seconds))
                """, p.addValue("hash", hash(token)).addValue("seconds", validFor.toSeconds()));
        return token;
    }

    /** Uses up a token and every other one of its kind, and returns whose it was. */
    public Long use(String token, Purpose purpose) {
        List<Map<String, Object>> found = db.rows("""
                update auth_tokens set used_at = now()
                where token_hash = :hash and purpose = :purpose and used_at is null and expires_at > now() returning user_id
                """, Db.p("hash", hash(token), "purpose", purpose.name()));
        if (found.isEmpty()) {
            throw ApiException.badRequest("LINK_EXPIRED", "This link has expired or was already used. Ask for a new one.");
        }
        Long userId = Db.id(found.get(0), "userId");
        db.update("update auth_tokens set used_at = now() where user_id = :uid and purpose = :purpose and used_at is null",
                Db.p("uid", userId, "purpose", purpose.name()));
        return userId;
    }

    static String hash(String value) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
