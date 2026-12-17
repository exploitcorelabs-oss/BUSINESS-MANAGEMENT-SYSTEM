package com.bms.common;

import org.springframework.http.HttpStatus;

/**
 * An error with an HTTP status and a message that is safe to show to the user.
 * The message is English; GlobalExceptionHandler translates it with the {@code error.<CODE>} message key
 * (see messages_sw.properties), filling {0}, {1}… from {@link #withArgs}.
 */
public class ApiException extends RuntimeException {
    private final HttpStatus status;
    private final String code;
    private String messageKey;
    private transient Object[] args = new Object[0];

    public ApiException(HttpStatus status, String code, String message) {
        super(message);
        this.status = status;
        this.code = code;
    }

    public HttpStatus getStatus() { return status; }
    public String getCode() { return code; }

    /** The message key used to translate this error: {@code error.<CODE>} unless set with {@link #withKey}. */
    public String getMessageKey() { return messageKey != null ? messageKey : "error." + code; }
    public Object[] getArgs() { return args; }

    /** Values for the {0}, {1}… placeholders of the translated message. Pass amounts as plain strings. */
    public ApiException withArgs(Object... args) {
        this.args = args;
        return this;
    }

    /** Uses a message key other than {@code error.<CODE>}, for codes that have more than one message. */
    public ApiException withKey(String key) {
        this.messageKey = key;
        return this;
    }

    public static ApiException notFound(String what) {
        // One key per kind of record (error.NOT_FOUND.Sale), since Swahili words agree with the noun's class.
        return new ApiException(HttpStatus.NOT_FOUND, "NOT_FOUND", what + " not found").withKey("error.NOT_FOUND." + what.replace(' ', '_'));
    }

    public static ApiException badRequest(String code, String message) {
        return new ApiException(HttpStatus.BAD_REQUEST, code, message);
    }

    public static ApiException conflict(String code, String message) {
        return new ApiException(HttpStatus.CONFLICT, code, message);
    }

    public static ApiException forbidden(String message) {
        return new ApiException(HttpStatus.FORBIDDEN, "FORBIDDEN", message);
    }
}
