package com.bms.inventory;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;

public interface StockMovementRepository extends JpaRepository<StockMovement, Long> {
    @Query("""
            select m from StockMovement m
            where m.businessId = :businessId
              and (:branchId is null or m.branchId = :branchId)
              and (:productId is null or m.productId = :productId)
              and (:type is null or m.type = :type)
              and m.createdAt >= :from and m.createdAt < :to
            """)
    Page<StockMovement> search(Long businessId, Long branchId, Long productId, MovementType type, Instant from, Instant to,
                               Pageable pageable);
}
