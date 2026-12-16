package com.bms.common;

import java.time.Instant;
import java.util.List;

public record ErrorResponse(Instant timestamp, int status, String code, String message,
                            List<FieldError> fieldErrors, Object details) {
    public record FieldError(String field, String message) {}
}
