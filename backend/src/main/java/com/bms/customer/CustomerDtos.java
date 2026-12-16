package com.bms.customer;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import java.time.Instant;

public final class CustomerDtos {
    private CustomerDtos() {}

    public record CustomerRequest(@NotBlank @Size(max = 150) String name,
                                  @Size(max = 50) String phone,
                                  @Email @Size(max = 254) String email,
                                  @Size(max = 500) String notes) {}

    public record CustomerResponse(Long id, String name, String phone, String email, String notes, Instant createdAt) {
        public static CustomerResponse from(Customer c) {
            return new CustomerResponse(c.getId(), c.getName(), c.getPhone(), c.getEmail(), c.getNotes(), c.getCreatedAt());
        }
    }
}
