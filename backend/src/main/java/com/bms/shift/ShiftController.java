package com.bms.shift;

import com.bms.common.PageResponse;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/shifts")
public class ShiftController {
    private final ShiftService shifts;

    public ShiftController(ShiftService shifts) {
        this.shifts = shifts;
    }

    /** The signed-in user's open shift, or 204 when there is none. */
    @GetMapping("/current")
    public ResponseEntity<ShiftDtos.Shift> current() {
        ShiftDtos.Shift s = shifts.current();
        return s == null ? ResponseEntity.noContent().build() : ResponseEntity.ok(s);
    }

    @PostMapping("/open")
    @ResponseStatus(HttpStatus.CREATED)
    public ShiftDtos.Shift open(@Valid @RequestBody ShiftDtos.OpenRequest req) {
        return shifts.open(req);
    }

    @PostMapping("/current/movements")
    @ResponseStatus(HttpStatus.CREATED)
    public ShiftDtos.Shift movement(@Valid @RequestBody ShiftDtos.MovementRequest req) {
        return shifts.addMovement(req);
    }

    @PostMapping("/current/close")
    public ShiftDtos.Shift closeCurrent(@Valid @RequestBody ShiftDtos.CloseRequest req) {
        return shifts.closeCurrent(req);
    }

    @PostMapping("/{id}/close")
    public ShiftDtos.Shift close(@PathVariable Long id, @Valid @RequestBody ShiftDtos.CloseRequest req) {
        return shifts.close(id, req);
    }

    /** Owners and managers see every shift; cashiers see their own. */
    @GetMapping
    public PageResponse<ShiftDtos.Shift> list(@RequestParam(required = false) Long userId,
                                              @RequestParam(defaultValue = "0") int page,
                                              @RequestParam(defaultValue = "25") int size) {
        return shifts.list(userId, page, size);
    }

    @GetMapping("/{id}")
    public ShiftDtos.Shift get(@PathVariable Long id) {
        return shifts.get(id);
    }
}
