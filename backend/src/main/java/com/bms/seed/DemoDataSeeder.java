package com.bms.seed;

import com.bms.business.Business;
import com.bms.business.BusinessRepository;
import com.bms.business.BusinessSetup;
import com.bms.customer.Customer;
import com.bms.customer.CustomerRepository;
import com.bms.inventory.InventoryDtos;
import com.bms.inventory.InventoryService;
import com.bms.product.Product;
import com.bms.product.ProductDtos;
import com.bms.product.ProductService;
import com.bms.sale.PaymentMethod;
import com.bms.sale.SaleDtos;
import com.bms.sale.SaleService;
import com.bms.security.AuthUser;
import com.bms.security.AuthUserToken;
import com.bms.security.Role;
import com.bms.user.AppUser;
import com.bms.user.UserRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/**
 * Development only: when SEED_DEMO_DATA=true and the database has no businesses, creates a demo business with
 * an owner, a manager and a cashier, a product catalogue, a customer and a few sales.
 */
@Component
@ConditionalOnProperty(name = "app.seed.enabled", havingValue = "true")
public class DemoDataSeeder implements ApplicationRunner {
    private static final Logger log = LoggerFactory.getLogger(DemoDataSeeder.class);

    public static final String OWNER_EMAIL = "owner@demo.local";
    public static final String MANAGER_EMAIL = "manager@demo.local";
    public static final String CASHIER_EMAIL = "cashier@demo.local";
    public static final String DEMO_PASSWORD = "Demo1234!";

    private final BusinessRepository businesses;
    private final UserRepository users;
    private final CustomerRepository customers;
    private final ProductService productService;
    private final InventoryService inventory;
    private final SaleService saleService;
    private final PasswordEncoder encoder;
    private final BusinessSetup setup;
    private final TransactionTemplate tx;

    public DemoDataSeeder(BusinessRepository businesses, UserRepository users, CustomerRepository customers,
                          ProductService productService, InventoryService inventory, SaleService saleService,
                          PasswordEncoder encoder, BusinessSetup setup, TransactionTemplate tx) {
        this.setup = setup;
        this.businesses = businesses;
        this.users = users;
        this.customers = customers;
        this.productService = productService;
        this.inventory = inventory;
        this.saleService = saleService;
        this.encoder = encoder;
        this.tx = tx;
    }

    @Override
    public void run(ApplicationArguments args) {
        if (businesses.count() > 0) {
            log.info("Demo data not seeded: the database already has a business");
            return;
        }
        try {
            seed();
            log.info("Demo data seeded. Sign in as {}, {} or {} with password {}", OWNER_EMAIL, MANAGER_EMAIL,
                    CASHIER_EMAIL, DEMO_PASSWORD);
        } finally {
            SecurityContextHolder.clearContext();
        }
    }

    private void seed() {
        AppUser[] people = tx.execute(status -> {
            Business b = new Business();
            b.setName("Demo Corner Shop");
            b.setCurrency("TZS");
            b.setTimezone("Africa/Dar_es_Salaam");
            b.setPricesIncludeTax(false);
            b.setDefaultTaxRate(new BigDecimal("18.000"));
            b.setTaxLabel("VAT");
            b.setDiscountsEnabled(true);
            b.setReceiptPrefix("DCS");
            b.setNextReceiptNumber(1);
            b.setNextRefundNumber(1);
            b.setAddress("12 Market Street");
            b.setPhone("+255 700 000 100");
            b.setReceiptFooter("Thank you for shopping with us!");
            b.setOnboardingCompleted(true);
            setup.create(b, "en");
            return new AppUser[]{
                    user(b, OWNER_EMAIL, "Olivia Owner", Role.OWNER),
                    user(b, MANAGER_EMAIL, "Mark Manager", Role.MANAGER),
                    user(b, CASHIER_EMAIL, "Cara Cashier", Role.CASHIER)};
        });

        actAs(people[1]);
        List<Product> catalogue = tx.execute(status -> {
            List<Product> list = new ArrayList<>();
            list.add(product("Mineral Water 500ml", "6001234500011", "Drinks", "1000", "600", 120, 24, "18"));
            list.add(product("Orange Juice 1L", "6001234500028", "Drinks", "4500", "3200", 40, 10, "18"));
            list.add(product("Cola 330ml Can", "6001234500035", "Drinks", "1500", "900", 96, 24, "18"));
            list.add(product("White Bread Loaf", "6001234500042", "Bakery", "2500", "1700", 25, 8, "0"));
            list.add(product("Fresh Milk 1L", "6001234500059", "Dairy", "3000", "2200", 30, 10, "0"));
            list.add(product("Eggs (Tray of 12)", "6001234500066", "Dairy", "6000", "4500", 15, 5, "0"));
            list.add(product("Long Grain Rice 2kg", "6001234500073", "Groceries", "8000", "6200", 20, 6, "18"));
            list.add(product("Cooking Oil 1L", "6001234500080", "Groceries", "6500", null, 18, 6, "18"));
            list.add(product("Bath Soap Bar", "6001234500097", "Household", "2000", "1200", 4, 10, "18"));
            list.add(product("Phone Charger Cable", null, "Electronics", "10000", "5000", 12, 3, "18"));
            return list;
        });
        tx.executeWithoutResult(status -> inventory.receive(new InventoryDtos.ReceiveRequest(
                catalogue.get(0).getId(), 48, "Supplier delivery, invoice DEMO-001", null, null)));

        Customer regular = tx.execute(status -> {
            Customer c = new Customer();
            c.setBusinessId(catalogue.get(0).getBusinessId());
            c.setName("Jane Regular");
            c.setPhone("+255 700 000 199");
            return customers.save(c);
        });

        actAs(people[2]);
        sale(null, List.of(line(catalogue.get(0), 2), line(catalogue.get(3), 1)), PaymentMethod.CASH, "10000");
        sale(regular.getId(), List.of(line(catalogue.get(6), 1), line(catalogue.get(4), 2)), PaymentMethod.CARD, null);
        sale(null, List.of(line(catalogue.get(2), 6)), PaymentMethod.MOBILE_MONEY, null);
    }

    private AppUser user(Business b, String email, String name, Role role) {
        AppUser u = new AppUser();
        u.setBusiness(b);
        u.setEmail(email);
        u.setFullName(name);
        u.setRole(role);
        u.setActive(true);
        u.setPasswordHash(encoder.encode(DEMO_PASSWORD));
        return users.save(u);
    }

    private Product product(String name, String barcode, String category, String price, String cost, int stock,
                            int threshold, String tax) {
        return productService.create(new ProductDtos.ProductRequest(name, barcode, category, new BigDecimal(price),
                cost == null ? null : new BigDecimal(cost), stock, threshold, new BigDecimal(tax), null, null, null, null,
                null, null));
    }

    private static SaleDtos.SaleItemRequest line(Product p, int qty) {
        return new SaleDtos.SaleItemRequest(p.getId(), qty, null);
    }

    private void sale(Long customerId, List<SaleDtos.SaleItemRequest> items, PaymentMethod method, String tendered) {
        tx.executeWithoutResult(status -> {
            // Quote first to learn the exact total, then pay it (or tender cash with change).
            SaleDtos.CreateSaleRequest probe = new SaleDtos.CreateSaleRequest(UUID.randomUUID(), customerId, items,
                    List.of(new SaleDtos.PaymentRequest(PaymentMethod.CASH, new BigDecimal("100000"), null)), null, null);
            var sale = saleService.create(probe);
            status.setRollbackOnly();
            pending = sale.getTotal();
        });
        BigDecimal total = pending;
        BigDecimal amount = tendered != null && new BigDecimal(tendered).compareTo(total) >= 0 ? new BigDecimal(tendered) : total;
        tx.executeWithoutResult(status -> saleService.create(new SaleDtos.CreateSaleRequest(UUID.randomUUID(), customerId,
                items, List.of(new SaleDtos.PaymentRequest(method, amount, null)), total, null)));
    }

    private BigDecimal pending;

    private static void actAs(AppUser u) {
        AuthUser au = new AuthUser(u.getId(), u.getBusiness().getId(), u.getRole(), u.getEmail(), u.getFullName(), u.getBranchId(),
                u.getRole().defaultPermissions());
        Jwt jwt = Jwt.withTokenValue("seed").header("alg", "none").subject(String.valueOf(u.getId()))
                .issuedAt(Instant.now()).expiresAt(Instant.now().plusSeconds(600)).build();
        SecurityContextHolder.getContext().setAuthentication(new AuthUserToken(au, jwt));
    }
}
