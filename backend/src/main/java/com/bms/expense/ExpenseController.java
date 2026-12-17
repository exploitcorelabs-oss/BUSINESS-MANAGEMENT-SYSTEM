package com.bms.expense;

import jakarta.validation.Valid;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.util.List;

@RestController
@RequestMapping("/api/expenses")
@PreAuthorize("hasAnyRole('OWNER','MANAGER')")
public class ExpenseController {
    private final ExpenseService expenses;

    public ExpenseController(ExpenseService expenses) {
        this.expenses = expenses;
    }

    @GetMapping
    public ExpenseDtos.ExpenseList search(
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
            @RequestParam(required = false) String category,
            @RequestParam(defaultValue = "false") boolean includeVoided,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "50") int size) {
        return expenses.search(from, to, category, includeVoided, page, size);
    }

    @GetMapping("/categories")
    public List<String> categories() {
        return expenses.categories();
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public ExpenseDtos.Expense create(@Valid @RequestBody ExpenseDtos.ExpenseRequest req) {
        return expenses.create(req);
    }

    @PostMapping("/{id}/void")
    public ExpenseDtos.Expense voidExpense(@PathVariable Long id, @Valid @RequestBody ExpenseDtos.VoidRequest req) {
        return expenses.voidExpense(id, req);
    }
}
