package com.bms.user;

import com.bms.business.Business;
import com.bms.common.BaseTimestamps;
import com.bms.security.Role;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.Instant;

@Entity
@Table(name = "users")
@Getter
@Setter
public class AppUser extends BaseTimestamps {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "business_id")
    private Business business;

    private String email;
    private String passwordHash;
    private String fullName;

    @Enumerated(EnumType.STRING)
    private Role role;

    private boolean active;

    /** Interface language, "en" or "sw"; null until the user picks one. */
    private String language;
    private Instant lastLoginAt;
}
