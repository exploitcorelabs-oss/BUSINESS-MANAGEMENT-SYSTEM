package com.bms.security;

import org.springframework.stereotype.Component;

import java.time.Duration;
import java.time.Instant;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/** Slows down password guessing: after 10 failures within 15 minutes an email is locked for 15 minutes. In-memory, per instance. */
@Component
public class LoginAttemptLimiter {
    private static final int MAX_FAILURES = 10;
    private static final Duration WINDOW = Duration.ofMinutes(15);

    private final Map<String, Attempts> attempts = new ConcurrentHashMap<>();

    public boolean isLocked(String email) {
        Attempts a = attempts.get(key(email));
        if (a == null) return false;
        if (a.firstFailure.plus(WINDOW).isBefore(Instant.now())) {
            attempts.remove(key(email));
            return false;
        }
        return a.count >= MAX_FAILURES;
    }

    public void recordFailure(String email) {
        attempts.compute(key(email), (k, a) -> {
            Instant now = Instant.now();
            if (a == null || a.firstFailure.plus(WINDOW).isBefore(now)) return new Attempts(now, 1);
            return new Attempts(a.firstFailure, a.count + 1);
        });
    }

    public void recordSuccess(String email) {
        attempts.remove(key(email));
    }

    private static String key(String email) {
        return email == null ? "" : email.trim().toLowerCase(Locale.ROOT);
    }

    private record Attempts(Instant firstFailure, int count) {}
}
