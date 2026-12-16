package com.bms.user;

import com.bms.security.Role;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.util.List;
import java.util.Optional;

public interface UserRepository extends JpaRepository<AppUser, Long> {
    @Query("select u from AppUser u join fetch u.business where lower(u.email) = lower(:email)")
    Optional<AppUser> findByEmailIgnoreCase(String email);

    boolean existsByEmailIgnoreCase(String email);

    @Query("select u from AppUser u where u.business.id = :businessId order by u.fullName")
    List<AppUser> findByBusinessId(Long businessId);

    @Query("select u from AppUser u where u.id = :id and u.business.id = :businessId")
    Optional<AppUser> findInBusiness(Long id, Long businessId);

    @Query("select count(u) from AppUser u where u.business.id = :businessId and u.role = :role and u.active = true")
    long countActiveByRole(Long businessId, Role role);
}
