package com.bms.security;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.bms.common.ErrorResponse;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

import java.io.IOException;
import java.time.Instant;
import java.util.Arrays;
import java.util.List;

@Configuration
@EnableMethodSecurity
public class SecurityConfig {

    @Bean
    SecurityFilterChain filterChain(HttpSecurity http, UserJwtConverter converter, JwtDecoder decoder,
                                    ObjectMapper mapper) throws Exception {
        http
                .csrf(csrf -> csrf.disable()) // stateless bearer tokens, no cookies
                .cors(cors -> {})
                .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(auth -> auth
                        .requestMatchers(HttpMethod.POST, "/api/auth/login", "/api/auth/register").permitAll()
                        .requestMatchers(HttpMethod.GET, "/api/auth/config").permitAll()
                        .requestMatchers("/actuator/health/**", "/actuator/health", "/actuator/info").permitAll()
                        // Role rules are checked here, before request bodies are read, and again on each
                        // controller method with @PreAuthorize.
                        .requestMatchers("/api/users/**", "/api/audit-logs/**").hasRole("OWNER")
                        .requestMatchers(HttpMethod.PUT, "/api/business").hasRole("OWNER")
                        .requestMatchers("/api/reports/**", "/api/inventory/**", "/api/expenses/**",
                                "/api/suppliers/**", "/api/purchase-orders/**", "/api/customers/debtors")
                        .hasAnyRole("OWNER", "MANAGER")
                        .requestMatchers(HttpMethod.POST, "/api/products", "/api/products/**").hasAnyRole("OWNER", "MANAGER")
                        .requestMatchers(HttpMethod.PUT, "/api/products/**", "/api/customers/**").hasAnyRole("OWNER", "MANAGER")
                        .requestMatchers(HttpMethod.POST, "/api/sales/*/refunds").hasAnyRole("OWNER", "MANAGER")
                        .requestMatchers("/api/**").authenticated()
                        .anyRequest().denyAll())
                .oauth2ResourceServer(o -> o
                        .jwt(jwt -> jwt.decoder(decoder).jwtAuthenticationConverter(converter))
                        .authenticationEntryPoint((req, res, ex) ->
                                write(res, mapper, 401, "UNAUTHENTICATED", "Your session has expired or is not valid. Sign in again."))
                        .accessDeniedHandler((req, res, ex) ->
                                write(res, mapper, 403, "FORBIDDEN", "Your role does not allow this action")))
                .exceptionHandling(e -> e
                        .authenticationEntryPoint((req, res, ex) ->
                                write(res, mapper, 401, "UNAUTHENTICATED", "Sign in to continue"))
                        .accessDeniedHandler((req, res, ex) ->
                                write(res, mapper, 403, "FORBIDDEN", "Your role does not allow this action")));
        return http.build();
    }

    private static void write(HttpServletResponse res, ObjectMapper mapper, int status, String code, String message)
            throws IOException {
        res.setStatus(status);
        res.setContentType(MediaType.APPLICATION_JSON_VALUE);
        mapper.writeValue(res.getOutputStream(), new ErrorResponse(Instant.now(), status, code, message, null, null));
    }

    @Bean
    JwtDecoder jwtDecoder(JwtService jwtService) {
        return jwtService.decoder();
    }

    @Bean
    PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder(12);
    }

    @Bean
    CorsConfigurationSource corsConfigurationSource(@Value("${app.cors.allowed-origins}") String origins) {
        CorsConfiguration config = new CorsConfiguration();
        config.setAllowedOrigins(Arrays.stream(origins.split(",")).map(String::trim).filter(s -> !s.isEmpty()).toList());
        config.setAllowedMethods(List.of("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"));
        config.setAllowedHeaders(List.of("Authorization", "Content-Type", "Accept-Language"));
        config.setExposedHeaders(List.of("Content-Disposition"));
        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/api/**", config);
        return source;
    }
}
