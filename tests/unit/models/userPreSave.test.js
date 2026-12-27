const bcrypt = require("bcrypt");

const User = require("../../../models/userModel");

// Run the schema's pre("save") hooks on a document without saving it (no database needed).
const runPreSave = (doc) => User.schema.s.hooks.execPre("save", doc, []);

const makeUser = (overrides = {}) =>
  new User({
    name: "Test User",
    email: "t@example.com",
    password: "password123",
    passwordConfirm: "password123",
    ...overrides,
  });

describe("User pre-save hook", () => {
  it("hashes a new password and drops passwordConfirm", async () => {
    const user = makeUser();

    await runPreSave(user);

    expect(user.password).not.toBe("password123");
    expect(await bcrypt.compare("password123", user.password)).toBe(true);
    expect(user.passwordConfirm).toBeUndefined();
  });

  it("does not set passwordChangedAt for a brand new user", async () => {
    const user = makeUser();

    await runPreSave(user);

    expect(user.passwordChangedAt).toBeUndefined();
  });

  it("sets passwordChangedAt (1s in the past) when an existing user changes their password", async () => {
    const user = makeUser();
    user.isNew = false;
    const before = Date.now();

    await runPreSave(user);

    expect(user.passwordChangedAt.getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect(user.passwordChangedAt.getTime()).toBeLessThanOrEqual(Date.now() - 1000 + 5);
  });

  it("leaves the password alone when it was not modified", async () => {
    const user = makeUser();
    user.isNew = false;
    jest.spyOn(user, "isModified").mockReturnValue(false);

    await runPreSave(user);

    expect(user.password).toBe("password123");
    expect(user.passwordChangedAt).toBeUndefined();
  });
});
