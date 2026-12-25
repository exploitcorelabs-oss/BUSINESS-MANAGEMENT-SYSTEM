package com.bms.module;

import com.bms.business.BusinessService;
import com.bms.common.ApiException;
import com.bms.security.AuthUserToken;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

import java.util.Set;

/** Refuses changes through a module the business has turned off. Reading stays possible. */
@Configuration
public class ModuleInterceptor implements WebMvcConfigurer, HandlerInterceptor {
    private final BusinessService businesses;

    public ModuleInterceptor(BusinessService businesses) {
        this.businesses = businesses;
    }

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(this).addPathPatterns("/api/**").excludePathPatterns("/api/auth/**");
    }

    @Override
    public boolean preHandle(HttpServletRequest req, HttpServletResponse res, Object handler) {
        if (req.getMethod().equals("GET") || req.getMethod().equals("OPTIONS")) return true;
        if (!(SecurityContextHolder.getContext().getAuthentication() instanceof AuthUserToken token)) return true;
        Set<Module> on = Module.parse(businesses.get(token.getPrincipal().businessId()).getModules());
        for (Module m : Module.values()) {
            if (!on.contains(m) && m.covers(req.getRequestURI())) {
                throw new ApiException(HttpStatus.FORBIDDEN, "MODULE_OFF",
                        "This part of the system is turned off for your business. An owner can turn it on in Settings.");
            }
        }
        return true;
    }
}
