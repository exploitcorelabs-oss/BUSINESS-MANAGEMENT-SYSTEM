package com.bms.security;

public enum Role {
    OWNER, MANAGER, CASHIER;

    public String authority() {
        return "ROLE_" + name();
    }
}
