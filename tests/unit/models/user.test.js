const crypto = require("crypto");
const bcrypt = require("bcrypt");

const User = require("../../../models/userModel");
const { validationMessages } = require("../../helpers/mongooseMocks");

const validData = () => ({
  name: "Test User",
  email: "Test@Example.com",
  password: "password123",
  passwordConfirm: "password123",
});

describe("User model", () => {
  describe("validation", () => {
    it("accepts valid data, lowercases the email and defaults the role", async () => {
      const user = new User(validData());

      expect(await validationMessages(user)).toEqual([]);
      expect(user.email).toBe("test@example.com");
      expect(user.role).toBe("customer");
      expect(user.tokenVersion).toBe(0);
    });

    it.each(["name", "email", "password", "passwordConfirm"])("requires %s", async (field) => {
      const data = validData();
      delete data[field];

      expect((await validationMessages(new User(data))).length).toBeGreaterThan(0);
    });

    it("rejects an invalid email", async () => {
      expect(await validationMessages(new User({ ...validData(), email: "not-an-email" }))).toContain(
        "Please Provide a Valid Email !",
      );
    });

    it("rejects a password shorter than 8 characters", async () => {
      const messages = await validationMessages(
        new User({ ...validData(), password: "short", passwordConfirm: "short" }),
      );
      expect(messages.length).toBeGreaterThan(0);
    });

    it("rejects mismatching passwords", async () => {
      expect(await validationMessages(new User({ ...validData(), passwordConfirm: "different1" }))).toContain(
        "Passwords are not matched !",
      );
    });

    it("rejects a role outside customer/admin/owner", async () => {
      expect((await validationMessages(new User({ ...validData(), role: "hacker" }))).length).toBe(1);
      expect(await validationMessages(new User({ ...validData(), role: "owner" }))).toEqual([]);
    });
  });

  describe("toJSON", () => {
    it("hides sensitive fields", () => {
      const json = new User({ ...validData(), active: true }).toJSON();

      expect(json).not.toHaveProperty("password");
      expect(json).not.toHaveProperty("passwordConfirm");
      expect(json).not.toHaveProperty("active");
      expect(json).not.toHaveProperty("tokenVersion");
      expect(json.email).toBe("test@example.com");
    });
  });

  describe("correctPassword", () => {
    it("compares a candidate password with the stored hash", async () => {
      const hash = await bcrypt.hash("password123", 4);
      const user = new User(validData());

      expect(await user.correctPassword("password123", hash)).toBe(true);
      expect(await user.correctPassword("wrong-password", hash)).toBe(false);
    });
  });

  describe("isPasswordChangedAfter", () => {
    it("returns false when the password was never changed", () => {
      expect(new User(validData()).isPasswordChangedAfter(1000)).toBe(false);
    });

    it("returns true when the token was issued before the password change", () => {
      const user = new User(validData());
      user.passwordChangedAt = new Date(2_000_000);

      expect(user.isPasswordChangedAfter(1000)).toBe(true); // token issued at t=1000s, change at t=2000s
    });

    it("returns false when the token was issued after the password change", () => {
      const user = new User(validData());
      user.passwordChangedAt = new Date(2_000_000);

      expect(user.isPasswordChangedAfter(3000)).toBe(false);
    });
  });

  describe("createPasswordResetToken", () => {
    it("returns a plain token, stores its sha256 hash and sets a 10 minute expiry", () => {
      const user = new User(validData());
      const before = Date.now();

      const token = user.createPasswordResetToken();

      expect(token).toMatch(/^[0-9a-f]{64}$/);
      expect(user.passwordResetToken).toBe(crypto.createHash("sha256").update(token).digest("hex"));
      expect(user.passwordResetToken).not.toBe(token);
      const expires = user.passwordResetExpires.getTime();
      expect(expires).toBeGreaterThanOrEqual(before + 10 * 60 * 1000);
      expect(expires).toBeLessThanOrEqual(Date.now() + 10 * 60 * 1000);
    });
  });
});
