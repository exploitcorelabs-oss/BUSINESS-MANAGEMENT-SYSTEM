package com.bms.sale;

import jakarta.persistence.LockModeType;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

public interface SaleRepository extends JpaRepository<Sale, Long> {
    Optional<Sale> findByBusinessIdAndClientRequestId(Long businessId, UUID clientRequestId);

    Optional<Sale> findByIdAndBusinessId(Long id, Long businessId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select s from Sale s where s.id = :id and s.businessId = :businessId")
    Optional<Sale> lockById(Long id, Long businessId);

    @Query(value = """
            select s from Sale s join fetch s.cashier left join fetch s.customer
            where s.businessId = :businessId
              and (:branchId is null or s.branchId = :branchId)
              and (:kind is null or s.kind = :kind)
              and (:receipt is null or lower(s.receiptNumber) like :receipt)
              and (:cashierId is null or s.cashier.id = :cashierId)
              and (:customerId is null or s.customer.id = :customerId)
              and (:status is null or s.status = :status)
              and (:method is null or exists (select 1 from SalePayment p where p.sale = s and p.method = :method))
              and s.createdAt >= :from and s.createdAt < :to
            """,
            countQuery = """
            select count(s) from Sale s
            where s.businessId = :businessId
              and (:branchId is null or s.branchId = :branchId)
              and (:kind is null or s.kind = :kind)
              and (:receipt is null or lower(s.receiptNumber) like :receipt)
              and (:cashierId is null or s.cashier.id = :cashierId)
              and (:customerId is null or s.customer.id = :customerId)
              and (:status is null or s.status = :status)
              and (:method is null or exists (select 1 from SalePayment p where p.sale = s and p.method = :method))
              and s.createdAt >= :from and s.createdAt < :to
            """)
    Page<Sale> search(Long businessId, Long branchId, SaleKind kind, String receipt, Long cashierId, Long customerId, SaleStatus status,
                      PaymentMethod method, Instant from, Instant to, Pageable pageable);
}
