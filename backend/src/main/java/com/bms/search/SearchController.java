package com.bms.search;

import com.bms.branch.BranchContext;
import com.bms.common.Db;
import com.bms.security.AuthUser;
import com.bms.security.CurrentUser;
import com.bms.security.Permission;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/** The search box at the top of every page. Finds only what the user could open. */
@RestController
public class SearchController {
    private final Db db;
    private final BranchContext branches;

    public SearchController(Db db, BranchContext branches) {
        this.db = db;
        this.branches = branches;
    }

    @GetMapping("/api/search")
    @Transactional(readOnly = true)
    public List<Map<String, Object>> search(@RequestParam String q) {
        if (q.trim().length() < 2) return List.of();
        AuthUser me = CurrentUser.get();
        var p = Db.p("bid", me.businessId(), "q", Db.like(q), "raw", q.trim(), "branch", branches.filter(),
                "only", me.can(Permission.SALES_VIEW_ALL) ? null : me.userId());
        List<Map<String, Object>> out = new ArrayList<>(db.rows("""
                select 'PRODUCT' as kind, id, name as title, coalesce(barcode, sku) as detail, selling_price as amount from products
                where business_id = :bid and active and (lower(name) like :q or barcode = :raw or lower(sku) like :q) order by name limit 6
                """, p));
        out.addAll(db.rows("""
                select 'CUSTOMER' as kind, id, name as title, coalesce(phone, email) as detail from customers
                where business_id = :bid and (lower(name) like :q or phone like :q or lower(email) like :q or lower(company) like :q) order by name limit 5
                """, p));
        out.addAll(db.rows("""
                select case s.kind when 'INVOICE' then 'INVOICE' else 'SALE' end as kind, s.id, s.receipt_number as title, c.name as detail, s.total as amount
                from sales s left join customers c on c.id = s.customer_id
                where s.business_id = :bid and lower(s.receipt_number) like :q and (cast(:only as bigint) is null or s.cashier_id = :only)
                  and (cast(:branch as bigint) is null or s.branch_id = :branch) order by s.created_at desc limit 5
                """, p));
        if (me.can(Permission.SALES_DOCUMENTS) || me.can(Permission.SALES_VIEW_ALL)) out.addAll(db.rows("""
                select d.type as kind, d.id, d.number as title, c.name as detail, d.total as amount from sales_documents d join customers c on c.id = d.customer_id
                where d.business_id = :bid and (lower(d.number) like :q or lower(c.name) like :q) and (cast(:only as bigint) is null or d.user_id = :only)
                  and (cast(:branch as bigint) is null or d.branch_id = :branch) order by d.created_at desc limit 4
                """, p));
        if (me.can(Permission.PURCHASING)) out.addAll(db.rows("""
                (select 'SUPPLIER' as kind, id, name as title, phone as detail from suppliers where business_id = :bid and (lower(name) like :q or phone like :q) order by name limit 4)
                union all
                (select 'PURCHASE_ORDER', o.id, o.po_number, s.name from purchase_orders o join suppliers s on s.id = o.supplier_id
                 where o.business_id = :bid and lower(o.po_number) like :q and (cast(:branch as bigint) is null or o.branch_id = :branch) limit 4)
                """, p));
        if (me.can(Permission.HR)) out.addAll(db.rows("""
                select 'EMPLOYEE' as kind, id, full_name as title, job_title as detail from employees
                where business_id = :bid and active and (lower(full_name) like :q or lower(employee_number) like :q)
                  and (cast(:branch as bigint) is null or branch_id = :branch) order by full_name limit 4
                """, p));
        return out;
    }
}
