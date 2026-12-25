package com.bms.security;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.ByteBuffer;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Instant;

/** Time-based one-time codes as authenticator apps make them (RFC 6238: SHA-1, 6 digits, 30 seconds). */
public final class Totp {
    private static final String BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    private static final SecureRandom RANDOM = new SecureRandom();

    private Totp() {}

    public static String newSecret() {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < 32; i++) sb.append(BASE32.charAt(RANDOM.nextInt(32)));
        return sb.toString();
    }

    /**
     * Checks a code, allowing for a clock 30 seconds off. Returns the time step it belongs to, or -1 when it is
     * wrong or not newer than lastStep, so that a code that was seen cannot be used again.
     */
    public static long verify(String secret, String code, long lastStep) {
        long now = Instant.now().getEpochSecond() / 30;
        for (long step = now - 1; step <= now + 1; step++) {
            if (step > lastStep && MessageDigest.isEqual(code(secret, step).getBytes(), code.getBytes())) return step;
        }
        return -1;
    }

    public static String code(String secret, long step) {
        try {
            Mac mac = Mac.getInstance("HmacSHA1");
            mac.init(new SecretKeySpec(decode(secret), "HmacSHA1"));
            byte[] h = mac.doFinal(ByteBuffer.allocate(8).putLong(step).array());
            int offset = h[h.length - 1] & 0xf;
            int n = ByteBuffer.wrap(h, offset, 4).getInt() & 0x7fffffff;
            return String.format("%06d", n % 1_000_000);
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }

    private static byte[] decode(String base32) {
        ByteBuffer out = ByteBuffer.allocate(base32.length() * 5 / 8);
        long buffer = 0;
        int bits = 0;
        for (char c : base32.toCharArray()) {
            buffer = (buffer << 5 | BASE32.indexOf(c)) & 0xffff;
            bits += 5;
            if (bits >= 8) {
                bits -= 8;
                out.put((byte) (buffer >> bits));
            }
        }
        return out.array();
    }
}
