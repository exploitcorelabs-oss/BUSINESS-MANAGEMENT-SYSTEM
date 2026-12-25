package com.bms.branch;

import com.bms.common.ApiException;
import com.bms.common.Db;
import com.bms.security.AuthUser;
import com.bms.security.CurrentUser;
import org.springframework.stereotype.Component;
import org.springframework.web.context.request.RequestAttributes;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.util.List;
import java.util.Map;

/**
 * Which branch the current request is about. A user assigned to a branch always works there. Anyone else picks one
 * with the X-Branch-Id header; without it, reads cover every branch and new records go to the default branch.
 */
@Component
public class BranchContext {
    public static final String HEADER = "X-Branch-Id";
    private static final String ATTRIBUTE = BranchContext.class.getName();

    private final Db db;

    public BranchContext(Db db) {
        this.db = db;
    }

    /** The branch to filter lists and reports by, or null for all branches. */
    public Long filter() {
        AuthUser me = CurrentUser.get();
        return me.branchId() != null ? me.branchId() : requested(me.businessId());
    }

    /** The branch a new record belongs to. */
    public Long current() {
        Long id = filter();
        return id != null ? id : defaultBranch(CurrentUser.businessId());
    }

    public Long defaultBranch(Long businessId) {
        return db.count("select id from branches where business_id = :bid and is_default", Db.p("bid", businessId));
    }

    /** Checks that a branch belongs to the business, is active, and is one the user may work in. */
    public Long require(Long branchId) {
        AuthUser me = CurrentUser.get();
        if (me.branchId() != null && !me.branchId().equals(branchId)) {
            throw ApiException.forbidden("You can only work in your own branch").withKey("error.OTHER_BRANCH");
        }
        return exists(branchId, me.businessId());
    }

    public Long exists(Long branchId, Long businessId) {
        List<Map<String, Object>> found = db.rows(
                "select id, active from branches where id = :id and business_id = :bid", Db.p("id", branchId, "bid", businessId));
        if (found.isEmpty()) throw ApiException.notFound("Branch");
        if (!(Boolean) found.get(0).get("active")) {
            throw ApiException.badRequest("BRANCH_INACTIVE", "This branch is closed");
        }
        return branchId;
    }

    private Long requested(Long businessId) {
        if (!(RequestContextHolder.getRequestAttributes() instanceof ServletRequestAttributes attrs)) return null;
        Object cached = attrs.getAttribute(ATTRIBUTE, RequestAttributes.SCOPE_REQUEST);
        if (cached != null) return (Long) cached;
        String header = attrs.getRequest().getHeader(HEADER);
        if (header == null || header.isBlank()) return null;
        long id;
        try {
            id = Long.parseLong(header.trim());
        } catch (NumberFormatException e) {
            throw ApiException.notFound("Branch");
        }
        exists(id, businessId);
        attrs.setAttribute(ATTRIBUTE, id, RequestAttributes.SCOPE_REQUEST);
        return id;
    }
}
