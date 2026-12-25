package com.bms.product;

import com.bms.branch.BranchContext;
import com.bms.common.Db;
import com.bms.common.PageResponse;
import com.bms.security.CurrentUser;
import com.bms.security.Permission;
import org.springframework.data.domain.Page;
import org.springframework.stereotype.Component;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** Adds the stock of the current branch to products, and leaves cost prices out for people who may not see them. */
@Component
public class ProductViews {
    private final Db db;
    private final BranchContext branches;

    public ProductViews(Db db, BranchContext branches) {
        this.db = db;
        this.branches = branches;
    }

    public ProductDtos.ProductResponse one(Product p) {
        return all(List.of(p)).get(0);
    }

    public PageResponse<ProductDtos.ProductResponse> page(Page<Product> page) {
        return new PageResponse<>(all(page.getContent()), page.getNumber(), page.getSize(), page.getTotalElements(), page.getTotalPages());
    }

    public List<ProductDtos.ProductResponse> all(List<Product> products) {
        if (products.isEmpty()) return List.of();
        Map<Long, Integer> stock = new HashMap<>();
        for (Map<String, Object> r : db.rows("select product_id, quantity from branch_stock where branch_id = :branch and product_id in (:ids)",
                Db.p("branch", branches.current(), "ids", products.stream().map(Product::getId).toList()))) {
            stock.put(Db.id(r, "productId"), ((Number) r.get("quantity")).intValue());
        }
        boolean cost = CurrentUser.get().can(Permission.COSTS_VIEW);
        return products.stream().map(p -> ProductDtos.ProductResponse.from(p, cost, stock.getOrDefault(p.getId(), 0))).toList();
    }
}
