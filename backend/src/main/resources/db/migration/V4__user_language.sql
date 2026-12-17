-- Each user's chosen interface language. NULL until they pick one; the app then keeps the device's choice.
ALTER TABLE users ADD COLUMN language VARCHAR(5) CHECK (language IN ('en', 'sw'));
