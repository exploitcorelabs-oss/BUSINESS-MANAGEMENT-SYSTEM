package com.bms.audit;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.bms.security.AuthUser;
import com.bms.security.CurrentUser;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/** Writes audit entries inside the caller's transaction, so an action and its audit entry are saved together or not at all. */
@Service
public class AuditService {
    private final AuditLogRepository repo;
    private final ObjectMapper mapper;

    public AuditService(AuditLogRepository repo, ObjectMapper mapper) {
        this.repo = repo;
        this.mapper = mapper;
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public void record(String action, String entityType, Long entityId, Object details) {
        AuthUser user = CurrentUser.get();
        record(user.businessId(), user.userId(), action, entityType, entityId, details);
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public void record(Long businessId, Long userId, String action, String entityType, Long entityId, Object details) {
        AuditLog log = new AuditLog();
        log.setBusinessId(businessId);
        log.setUserId(userId);
        log.setAction(action);
        log.setEntityType(entityType);
        log.setEntityId(entityId);
        log.setDetails(toJson(details));
        repo.save(log);
    }

    private String toJson(Object details) {
        if (details == null) return null;
        try {
            return mapper.writeValueAsString(details);
        } catch (JsonProcessingException e) {
            return String.valueOf(details);
        }
    }
}
