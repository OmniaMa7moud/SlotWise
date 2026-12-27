// Forgot / reset / update password flows. Models, e-mail and queue jobs are mocked.
jest.mock("../../models/userModel", () => ({ findById: jest.fn(), findOne: jest.fn() }));
jest.mock("../../utils/email", () => jest.fn());
jest.mock("../../src/queues/bookingJobs", () => ({ enqueueWaitlistProcessing: jest.fn() }));
jest.mock("../../src/queues/emailJobs", () => ({ enqueueBookingConfirmationEmail: jest.fn() }));

const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const request = require("supertest");

const User = require("../../models/userModel");
const sendEmail = require("../../utils/email");
const app = require("../../app");
const { query } = require("../helpers/mongooseMocks");
const { loginAs, oid } = require("../helpers/auth");

const originalEnv = process.env.NODE_ENV;
beforeAll(() => {
  process.env.NODE_ENV = "production"; // see tests/api/auth.test.js
});
afterAll(() => {
  process.env.NODE_ENV = originalEnv;
});

describe("POST /api/v1/users/forgot-password", () => {
  const makeUser = () => ({
    email: "t@example.com",
    createPasswordResetToken: jest.fn(() => "plain-reset-token"),
    save: jest.fn().mockResolvedValue(undefined),
    passwordResetToken: "hashed",
    passwordResetExpires: 123,
  });

  it("saves a reset token and e-mails the user", async () => {
    const user = makeUser();
    User.findOne.mockResolvedValue(user);
    sendEmail.mockResolvedValue(undefined);

    const res = await request(app).post("/api/v1/users/forgot-password").send({ email: user.email });

    expect(res.status).toBe(200);
    expect(User.findOne).toHaveBeenCalledWith({ email: user.email });
    expect(user.save).toHaveBeenCalledWith({ validateBeforeSave: false });
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ email: user.email, subject: expect.stringContaining("Password reset") }),
    );
    expect(sendEmail.mock.calls[0][0].message).toContain("plain-reset-token");
  });

  // KNOWN BUG: the e-mailed link points to /users/resetPassword/:token, but the
  // route is PATCH /users/reset-password/:token, so the link in the e-mail is broken.
  // This test fails until the URL is fixed.
  it("e-mails a link that matches the real reset-password route", async () => {
    User.findOne.mockResolvedValue(makeUser());
    sendEmail.mockResolvedValue(undefined);

    await request(app).post("/api/v1/users/forgot-password").send({ email: "t@example.com" });

    expect(sendEmail.mock.calls[0][0].message).toContain("/api/v1/users/reset-password/plain-reset-token");
  });

  it("returns 404 for an unknown e-mail", async () => {
    User.findOne.mockResolvedValue(null);

    const res = await request(app).post("/api/v1/users/forgot-password").send({ email: "x@example.com" });

    expect(res.status).toBe(404);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("clears the reset token and returns 500 when the e-mail cannot be sent", async () => {
    const user = makeUser();
    User.findOne.mockResolvedValue(user);
    sendEmail.mockRejectedValue(new Error("SMTP down"));

    const res = await request(app).post("/api/v1/users/forgot-password").send({ email: user.email });

    expect(res.status).toBe(500);
    expect(user.passwordResetToken).toBeUndefined();
    expect(user.passwordResetExpires).toBeUndefined();
    expect(user.save).toHaveBeenCalledTimes(2);
  });
});

describe("PATCH /api/v1/users/reset-password/:token", () => {
  const body = { password: "newpassword123", passwordConfirm: "newpassword123" };

  it("sets the new password for a valid, unexpired token and logs the user in", async () => {
    const user = { _id: oid(), tokenVersion: 0, passwordResetToken: "x", passwordResetExpires: 1, save: jest.fn() };
    User.findOne.mockResolvedValue(user);

    const res = await request(app).patch("/api/v1/users/reset-password/plain-token").send(body);

    expect(res.status).toBe(200);
    expect(jwt.verify(res.body.token, process.env.JWT_SECRET).id).toBe(user._id.toString());
    expect(user).toMatchObject({ password: body.password, passwordConfirm: body.passwordConfirm });
    expect(user.passwordResetToken).toBeUndefined();
    expect(user.passwordResetExpires).toBeUndefined();
    expect(user.save).toHaveBeenCalledTimes(1);
  });

  it("looks the user up by the sha256 hash of the token and its expiry", async () => {
    User.findOne.mockResolvedValue(null);

    await request(app).patch("/api/v1/users/reset-password/plain-token").send(body);

    expect(User.findOne).toHaveBeenCalledWith({
      passwordResetToken: crypto.createHash("sha256").update("plain-token").digest("hex"),
      passwordResetExpires: { $gt: expect.any(Number) },
    });
  });

  it("returns 404 for an invalid or expired token", async () => {
    User.findOne.mockResolvedValue(null);

    const res = await request(app).patch("/api/v1/users/reset-password/bad").send(body);

    expect(res.status).toBe(404);
    expect(res.body.message).toBe("Token is invalid or had expired !");
  });
});

describe("PATCH /api/v1/users/update-password", () => {
  const body = { currentPassword: "oldpassword1", password: "newpassword123", passwordConfirm: "newpassword123" };
  const loggedIn = (passwordOk) =>
    loginAs("customer", {
      password: "hash",
      correctPassword: jest.fn(async () => passwordOk),
      save: jest.fn().mockResolvedValue(undefined),
    });

  it("requires authentication", async () => {
    expect((await request(app).patch("/api/v1/users/update-password").send(body)).status).toBe(401);
  });

  it("changes the password when the current one is correct", async () => {
    const { user, auth } = loggedIn(true);

    const res = await request(app).patch("/api/v1/users/update-password").set(auth).send(body);

    expect(res.status).toBe(200);
    expect(res.body.token).toEqual(expect.any(String));
    expect(user.correctPassword).toHaveBeenCalledWith(body.currentPassword, "hash");
    expect(user).toMatchObject({ password: body.password, passwordConfirm: body.passwordConfirm });
    expect(user.save).toHaveBeenCalledTimes(1);
  });

  it("returns 401 and keeps the password when the current one is wrong", async () => {
    const { user, auth } = loggedIn(false);

    const res = await request(app).patch("/api/v1/users/update-password").set(auth).send(body);

    expect(res.status).toBe(401);
    expect(res.body.message).toBe("Incorrect current password !");
    expect(user.save).not.toHaveBeenCalled();
  });

  it("returns 404 when the user disappears after authentication", async () => {
    const { user, auth } = loggedIn(true);
    // 1st lookup (protect) finds the user, 2nd lookup (controller) finds nothing
    User.findById.mockReturnValueOnce(query(user)).mockReturnValueOnce(query(null));

    const res = await request(app).patch("/api/v1/users/update-password").set(auth).send(body);

    expect(res.status).toBe(404);
  });
});
