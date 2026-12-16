package com.bms.product;

import com.bms.common.PageResponse;
import com.bms.common.Pages;
import com.bms.security.CurrentUser;
import jakarta.validation.Valid;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/products")
public class ProductController {
    private final ProductService service;

    public ProductController(ProductService service) {
        this.service = service;
    }

    @GetMapping
    public PageResponse<ProductDtos.ProductResponse> search(@RequestParam(required = false) String q,
                                                            @RequestParam(required = false) String category,
                                                            @RequestParam(defaultValue = "active") String status,
                                                            @RequestParam(defaultValue = "false") boolean lowStock,
                                                            @RequestParam(defaultValue = "0") int page,
                                                            @RequestParam(defaultValue = "25") int size,
                                                            @RequestParam(defaultValue = "name") String sort) {
        Sort order = switch (sort) {
            case "stock" -> Sort.by("stockQuantity", "name");
            case "recent" -> Sort.by(Sort.Direction.DESC, "updatedAt");
            default -> Sort.by("name", "id");
        };
        boolean cost = CurrentUser.get().isManagerOrOwner();
        return PageResponse.of(service.search(q, category, status, lowStock, Pages.of(page, size, order)),
                p -> ProductDtos.ProductResponse.from(p, cost));
    }

    @GetMapping("/categories")
    public List<String> categories() {
        return service.categories();
    }

    @GetMapping("/barcode/{barcode}")
    public ProductDtos.ProductResponse byBarcode(@PathVariable String barcode) {
        return ProductDtos.ProductResponse.from(service.byBarcode(barcode), CurrentUser.get().isManagerOrOwner());
    }

    @GetMapping("/{id}")
    public ProductDtos.ProductResponse get(@PathVariable Long id) {
        return ProductDtos.ProductResponse.from(service.get(id), CurrentUser.get().isManagerOrOwner());
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasAnyRole('OWNER','MANAGER')")
    public ProductDtos.ProductResponse create(@Valid @RequestBody ProductDtos.ProductRequest req) {
        return ProductDtos.ProductResponse.from(service.create(req), true);
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAnyRole('OWNER','MANAGER')")
    public ProductDtos.ProductResponse update(@PathVariable Long id, @Valid @RequestBody ProductDtos.ProductRequest req) {
        return ProductDtos.ProductResponse.from(service.update(id, req), true);
    }

    @PostMapping("/{id}/archive")
    @PreAuthorize("hasAnyRole('OWNER','MANAGER')")
    public ProductDtos.ProductResponse archive(@PathVariable Long id) {
        return ProductDtos.ProductResponse.from(service.setActive(id, false), true);
    }

    @PostMapping("/{id}/restore")
    @PreAuthorize("hasAnyRole('OWNER','MANAGER')")
    public ProductDtos.ProductResponse restore(@PathVariable Long id) {
        return ProductDtos.ProductResponse.from(service.setActive(id, true), true);
    }
}
