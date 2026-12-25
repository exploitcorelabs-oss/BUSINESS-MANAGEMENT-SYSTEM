package com.bms.user;

import com.bms.security.Role;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;

import java.util.List;
import java.util.Optional;

public interface UserRepository extends JpaRepository<AppUser, Long> {
    @Query("select u from AppUser u join fetch u.business where lower(u.email) = lower(:email)")
    Optional<AppUser> findByEmailIgnoreCase(String email);

    /** The person signing in, by email address or user name. A user name cannot contain @, so the two never mix. */
    @Query("select u from AppUser u join fetch u.business where lower(u.email) = lower(:login) or lower(u.username) = lower(:login)")
    Optional<AppUser> findByLogin(String login);

    /** Locked, so a one-time code cannot be used twice at the same moment. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select u from AppUser u where u.id = :id")
    Optional<AppUser> lockById(Long id);

    boolean existsByUsernameIgnoreCase(String username);

    boolean existsByEmailIgnoreCase(String email);

    @Query("select u from AppUser u where u.business.id = :businessId order by u.fullName")
    List<AppUser> findByBusinessId(Long businessId);

    @Query("select u from AppUser u where u.id = :id and u.business.id = :businessId")
    Optional<AppUser> findInBusiness(Long id, Long businessId);

    @Query("select count(u) from AppUser u where u.business.id = :businessId and u.role = :role and u.active = true")
    long countActiveByRole(Long businessId, Role role);
}
