package com.bms.product;

import com.bms.common.PageResponse;
import com.bms.common.Pages;
import jakarta.validation.Valid;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/products")
public class ProductController {
    private final ProductService service;
    private final ProductViews views;

    public ProductController(ProductService service, ProductViews views) {
        this.views = views;
        this.service = service;
    }

    @GetMapping
    public PageResponse<ProductDtos.ProductResponse> search(@RequestParam(required = false) String q,
                                                            @RequestParam(required = false) String category,
                                                            @RequestParam(defaultValue = "active") String status,
                                                            @RequestParam(defaultValue = "false") boolean lowStock,
                                                            @RequestParam(required = false) Long familyId,
                                                            @RequestParam(defaultValue = "0") int page,
                                                            @RequestParam(defaultValue = "25") int size,
                                                            @RequestParam(defaultValue = "name") String sort) {
        Sort order = switch (sort) {
            case "stock" -> Sort.by("stockQuantity", "name");
            case "recent" -> Sort.by(Sort.Direction.DESC, "updatedAt");
            default -> Sort.by("name", "id");
        };
        return views.page(service.search(q, category, status, lowStock, familyId, Pages.of(page, size, order)));
    }

    @GetMapping("/categories")
    public List<String> categories() {
        return service.categories();
    }

    @GetMapping("/barcode/{barcode}")
    public ProductDtos.ProductResponse byBarcode(@PathVariable String barcode) {
        return views.one(service.byBarcode(barcode));
    }

    @GetMapping("/{id}")
    public ProductDtos.ProductResponse get(@PathVariable Long id) {
        return views.one(service.get(id));
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasAuthority('PRODUCTS_MANAGE')")
    public ProductDtos.ProductResponse create(@Valid @RequestBody ProductDtos.ProductRequest req) {
        return views.one(service.create(req));
    }

    @PostMapping("/variants")
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasAuthority('PRODUCTS_MANAGE')")
    public List<ProductDtos.ProductResponse> createVariants(@Valid @RequestBody ProductDtos.VariantsRequest req) {
        return views.all(service.createVariants(req));
    }

    /** Adds many products at once, all or none. */
    @PostMapping("/import")
    @PreAuthorize("hasAuthority('PRODUCTS_MANAGE')")
    public Map<String, Object> importProducts(@Valid @RequestBody ProductDtos.ImportRequest req) {
        return Map.of("created", service.importAll(req));
    }

    /** Stock of one product in every branch. */
    @GetMapping("/{id}/stock")
    public List<Map<String, Object>> stock(@PathVariable Long id) {
        return service.stockByBranch(id);
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('PRODUCTS_MANAGE')")
    public ProductDtos.ProductResponse update(@PathVariable Long id, @Valid @RequestBody ProductDtos.ProductRequest req) {
        return views.one(service.update(id, req));
    }

    @PostMapping("/{id}/archive")
    @PreAuthorize("hasAuthority('PRODUCTS_MANAGE')")
    public ProductDtos.ProductResponse archive(@PathVariable Long id) {
        return views.one(service.setActive(id, false));
    }

    @PostMapping("/{id}/restore")
    @PreAuthorize("hasAuthority('PRODUCTS_MANAGE')")
    public ProductDtos.ProductResponse restore(@PathVariable Long id) {
        return views.one(service.setActive(id, true));
    }
}
