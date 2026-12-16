package com.bms.audit;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;

public interface AuditLogRepository extends JpaRepository<AuditLog, Long> {
    @Query("""
            select a from AuditLog a
            where a.businessId = :businessId
              and (:action is null or a.action = :action)
              and (:entityType is null or a.entityType = :entityType)
              and a.createdAt >= :from and a.createdAt < :to
            """)
    Page<AuditLog> search(Long businessId, String action, String entityType, Instant from, Instant to, Pageable pageable);
}
