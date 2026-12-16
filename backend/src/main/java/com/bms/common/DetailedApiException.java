package com.bms.common;

import org.springframework.http.HttpStatus;

/** An ApiException that carries structured details for the client, such as the existing product for a duplicate barcode. */
public class DetailedApiException extends ApiException {
    private final transient Object details;

    public DetailedApiException(HttpStatus status, String code, String message, Object details) {
        super(status, code, message);
        this.details = details;
    }

    public Object getDetails() { return details; }
}
