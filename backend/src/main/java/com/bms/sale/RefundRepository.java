package com.bms.sale;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.util.List;

public interface RefundRepository extends JpaRepository<Refund, Long> {
    @Query("select r from Refund r join fetch r.user where r.sale.id = :saleId order by r.createdAt, r.id")
    List<Refund> findBySaleId(Long saleId);
}
