package com.bms.audit;

import com.bms.business.BusinessService;
import com.bms.common.DateRange;
import com.bms.common.PageResponse;
import com.bms.common.Pages;
import com.bms.security.CurrentUser;
import com.bms.user.UserRepository;
import org.springframework.data.domain.Sort;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.time.Instant;
import java.time.LocalDate;
import java.util.Map;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api/audit-logs")
@PreAuthorize("hasAuthority('AUDIT')")
public class AuditController {
    private final AuditLogRepository repo;
    private final UserRepository users;
    private final BusinessService businesses;

    public AuditController(AuditLogRepository repo, UserRepository users, BusinessService businesses) {
        this.repo = repo;
        this.users = users;
        this.businesses = businesses;
    }

    public record AuditEntry(Long id, Long userId, String userName, String action, String entityType, Long entityId,
                             String details, Instant createdAt) {}

    @GetMapping
    @Transactional(readOnly = true)
    public PageResponse<AuditEntry> list(@RequestParam(required = false) String action,
                                         @RequestParam(required = false) String entityType,
                                         @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
                                         @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
                                         @RequestParam(defaultValue = "0") int page,
                                         @RequestParam(defaultValue = "50") int size) {
        Long bid = CurrentUser.businessId();
        DateRange range = DateRange.of(from, to, businesses.zone(bid));
        var result = repo.search(bid, blank(action), blank(entityType), range.fromOrMin(), range.toOrMax(),
                Pages.of(page, size, Sort.by(Sort.Direction.DESC, "createdAt", "id")));
        Map<Long, String> names = users.findByBusinessId(bid).stream()
                .collect(Collectors.toMap(u -> u.getId(), u -> u.getFullName()));
        return PageResponse.of(result, a -> new AuditEntry(a.getId(), a.getUserId(), names.get(a.getUserId()),
                a.getAction(), a.getEntityType(), a.getEntityId(), a.getDetails(), a.getCreatedAt()));
    }

    private static String blank(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }
}
