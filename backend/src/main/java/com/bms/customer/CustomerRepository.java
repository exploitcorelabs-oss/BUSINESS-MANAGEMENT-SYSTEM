package com.bms.customer;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.util.Optional;

public interface CustomerRepository extends JpaRepository<Customer, Long> {
    Optional<Customer> findByIdAndBusinessId(Long id, Long businessId);

    @Query("""
            select c from Customer c
            where c.businessId = :businessId
              and (:q is null or lower(c.name) like :q or lower(c.email) like :q or c.phone like :q or lower(c.company) like :q)
              and (:segment is null or c.segment = :segment)
              and (:owing = false or c.balance > 0)
            """)
    Page<Customer> search(Long businessId, String q, String segment, boolean owing, Pageable pageable);
}
