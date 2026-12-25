package com.bms.common;

import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.ResultSetMetaData;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Supplier;

/**
 * Small layer over JDBC for list screens and reports: rows come back as maps with camelCase keys, ready to be sent
 * as JSON, and NULL columns are left out. Every caller must filter by the signed-in user's business.
 */
@Component
public class Db {
    private final NamedParameterJdbcTemplate jdbc;

    public Db(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public static MapSqlParameterSource p(Object... keyValues) {
        MapSqlParameterSource p = new MapSqlParameterSource();
        for (int i = 0; i < keyValues.length; i += 2) p.addValue((String) keyValues[i], keyValues[i + 1]);
        return p;
    }

    public List<Map<String, Object>> rows(String sql, MapSqlParameterSource p) {
        return jdbc.query(sql, p, (rs, i) -> row(rs));
    }

    /** The single matching row, or the given error when there is none. */
    public Map<String, Object> one(String sql, MapSqlParameterSource p, Supplier<? extends RuntimeException> missing) {
        List<Map<String, Object>> list = rows(sql, p);
        if (list.isEmpty()) throw missing.get();
        return list.get(0);
    }

    public PageResponse<Map<String, Object>> page(String select, String from, String orderBy, MapSqlParameterSource p,
                                                  int page, int size) {
        int safeSize = Math.min(Math.max(size, 1), Pages.MAX_SIZE);
        int safePage = Math.max(page, 0);
        long total = count("select count(*) " + from, p);
        p.addValue("limit", safeSize).addValue("offset", (long) safePage * safeSize);
        List<Map<String, Object>> content = rows(select + " " + from + " order by " + orderBy + " limit :limit offset :offset", p);
        return new PageResponse<>(content, safePage, safeSize, total, (int) ((total + safeSize - 1) / safeSize));
    }

    /** Runs an insert ... returning id. */
    public long insert(String sql, MapSqlParameterSource p) {
        Long id = jdbc.queryForObject(sql + " returning id", p, Long.class);
        if (id == null) throw new IllegalStateException("Insert returned no id");
        return id;
    }

    public int update(String sql, MapSqlParameterSource p) {
        return jdbc.update(sql, p);
    }

    public long count(String sql, MapSqlParameterSource p) {
        Long n = jdbc.queryForObject(sql, p, Long.class);
        return n == null ? 0 : n;
    }

    public BigDecimal money(String sql, MapSqlParameterSource p) {
        BigDecimal v = jdbc.queryForObject(sql, p, BigDecimal.class);
        return Money.round(v == null ? BigDecimal.ZERO : v);
    }

    /** Hands out the next number for a document type, e.g. QT-000012. Serialised per business and type. */
    public String nextNumber(Long businessId, String name, String prefix) {
        Long n = jdbc.queryForObject("""
                insert into counters (business_id, name, next_value) values (:bid, :name, 2)
                on conflict (business_id, name) do update set next_value = counters.next_value + 1
                returning next_value - 1
                """, p("bid", businessId, "name", name), Long.class);
        return prefix + "-" + String.format("%06d", n);
    }

    /** A lower-case LIKE pattern for a search box, or null when it is empty. */
    public static String like(String q) {
        return q == null || q.isBlank() ? null
                : "%" + q.trim().toLowerCase(java.util.Locale.ROOT).replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
    }

    public static String blank(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }

    public static Long id(Map<String, Object> row, String key) {
        Object v = row.get(key);
        return v == null ? null : ((Number) v).longValue();
    }

    public static BigDecimal dec(Map<String, Object> row, String key) {
        Object v = row.get(key);
        return v == null ? Money.zero() : Money.round(new BigDecimal(v.toString()));
    }

    private static Map<String, Object> row(ResultSet rs) throws SQLException {
        ResultSetMetaData md = rs.getMetaData();
        Map<String, Object> m = new LinkedHashMap<>();
        for (int c = 1; c <= md.getColumnCount(); c++) {
            Object v = switch (md.getColumnTypeName(c)) {
                case "timestamptz" -> {
                    OffsetDateTime t = rs.getObject(c, OffsetDateTime.class);
                    yield t == null ? null : t.toInstant();
                }
                case "date" -> rs.getObject(c, java.time.LocalDate.class);
                default -> rs.getObject(c);
            };
            if (v != null) m.put(camel(md.getColumnLabel(c)), v);
        }
        return m;
    }

    private static String camel(String s) {
        StringBuilder sb = new StringBuilder();
        boolean up = false;
        for (char ch : s.toCharArray()) {
            if (ch == '_') up = true;
            else {
                sb.append(up ? Character.toUpperCase(ch) : ch);
                up = false;
            }
        }
        return sb.toString();
    }
}
