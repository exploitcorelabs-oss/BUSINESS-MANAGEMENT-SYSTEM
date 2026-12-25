package com.bms.customer;

import jakarta.validation.constraints.*;

import java.math.BigDecimal;

import java.time.Instant;

public final class CustomerDtos {
    private CustomerDtos() {}

    public record CustomerRequest(@NotBlank @Size(max = 150) String name,
                                  @Size(max = 50) String phone,
                                  @Email @Size(max = 254) String email,
                                  @Size(max = 500) String notes,
                                  @DecimalMin("0.00") @Digits(integer = 12, fraction = 2) BigDecimal creditLimit,
                                  @Size(max = 150) String company,
                                  @Size(max = 300) String address,
                                  @Size(max = 60) String taxNumber,
                                  @Size(max = 40) String segment) {}

    public record CustomerResponse(Long id, String name, String phone, String email, String notes,
                                   BigDecimal creditLimit, BigDecimal balance, Instant createdAt, String company,
                                   String address, String taxNumber, String segment) {
        public static CustomerResponse from(Customer c) {
            return new CustomerResponse(c.getId(), c.getName(), c.getPhone(), c.getEmail(), c.getNotes(),
                    c.getCreditLimit(), c.getBalance() == null ? BigDecimal.ZERO : c.getBalance(), c.getCreatedAt(),
                    c.getCompany(), c.getAddress(), c.getTaxNumber(), c.getSegment());
        }
    }
}
