package com.bms.product;

import jakarta.persistence.LockModeType;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface ProductRepository extends JpaRepository<Product, Long> {
    Optional<Product> findByIdAndBusinessId(Long id, Long businessId);

    Optional<Product> findByBusinessIdAndBarcode(Long businessId, String barcode);

    @Query("select p from Product p where p.businessId = :businessId and lower(p.sku) = lower(:sku)")
    Optional<Product> findBySku(Long businessId, String sku);

    /** Locks products in id order, so two concurrent sales never deadlock and never oversell. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select p from Product p where p.businessId = :businessId and p.id in :ids order by p.id")
    List<Product> lockAll(Long businessId, Collection<Long> ids);

    @Query("""
            select p from Product p
            where p.businessId = :businessId
              and (:q is null or lower(p.name) like :q or p.barcode = :rawQ or lower(p.sku) like :q or lower(p.category) like :q)
              and (:category is null or p.category = :category)
              and (:active is null or p.active = :active)
              and (:lowStock = false or (p.trackStock = true and p.stockQuantity <= p.lowStockThreshold))
              and (:familyId is null or p.familyId = :familyId)
            """)
    Page<Product> search(Long businessId, String q, String rawQ, String category, Boolean active, boolean lowStock,
                         Long familyId, Pageable pageable);

    @Query("select distinct p.category from Product p where p.businessId = :businessId and p.category is not null order by p.category")
    List<String> categories(Long businessId);
}
