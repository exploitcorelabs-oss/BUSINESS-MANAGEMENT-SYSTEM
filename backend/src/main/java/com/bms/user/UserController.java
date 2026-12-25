package com.bms.user;

import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/users")
@PreAuthorize("hasRole('OWNER')")
public class UserController {
    private final UserService service;

    public UserController(UserService service) {
        this.service = service;
    }

    @GetMapping
    public List<UserDtos.UserResponse> list() {
        return service.list().stream().map(UserDtos.UserResponse::from).toList();
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public UserDtos.UserResponse create(@Valid @RequestBody UserDtos.CreateUserRequest req) {
        return UserDtos.UserResponse.from(service.create(req));
    }

    @PutMapping("/{id}")
    public UserDtos.UserResponse update(@PathVariable Long id, @Valid @RequestBody UserDtos.UpdateUserRequest req) {
        return UserDtos.UserResponse.from(service.update(id, req));
    }

    @PostMapping("/{id}/reset-password")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void resetPassword(@PathVariable Long id, @Valid @RequestBody UserDtos.ResetPasswordRequest req) {
        service.resetPassword(id, req);
    }

    @PostMapping("/{id}/reset-2fa")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void resetTwoFactor(@PathVariable Long id) {
        service.resetTwoFactor(id);
    }
}
