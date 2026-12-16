package com.bms.sale;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.util.Collection;
import java.util.List;

public interface SalePaymentRepository extends JpaRepository<SalePayment, Long> {
    @Query("select p from SalePayment p where p.sale.id in :saleIds order by p.id")
    List<SalePayment> findBySaleIds(Collection<Long> saleIds);
}
