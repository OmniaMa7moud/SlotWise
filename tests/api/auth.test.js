// Models and queue jobs are mocked: no database and no Redis are involved.
jest.mock("../../models/userModel", () => ({
  findById: jest.fn(),
  findOne: jest.fn(),
  findByIdAndUpdate: jest.fn(),
  create: jest.fn(),
}));
jest.mock("../../src/queues/bookingJobs", () => ({ enqueueWaitlistProcessing: jest.fn() }));
jest.mock("../../src/queues/emailJobs", () => ({ enqueueBookingConfirmationEmail: jest.fn() }));

const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const request = require("supertest");

const User = require("../../models/userModel");
const app = require("../../app");
const { query } = require("../helpers/mongooseMocks");
const { freezeDate } = require("../helpers/fakeDate");

const NOW = new Date("2026-03-15T12:00:00Z");
const originalEnv = process.env.NODE_ENV;

beforeAll(() => {
  // The global error handler only exposes real status codes/messages in
  // "production"/"development"; any other value returns a generic 500.
  process.env.NODE_ENV = "production";
  freezeDate(NOW);
});

afterAll(() => {
  process.env.NODE_ENV = originalEnv;
  jest.useRealTimers();
});

const makeUser = (overrides = {}) => ({
  _id: new mongoose.Types.ObjectId(),
  role: "customer",
  tokenVersion: 0,
  isPasswordChangedAfter: jest.fn(() => false),
  ...overrides,
});

const tokenFor = (user, tokenVersion = user.tokenVersion) =>
  jwt.sign({ id: user._id, tokenVersion }, process.env.JWT_SECRET, { expiresIn: "1d" });

describe("basics", () => {
  it("GET /api/v1/health returns 200", async () => {
    const res = await request(app).get("/api/v1/health");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "success", message: "SlotWise API is running" });
  });

  it("returns 404 for unknown routes", async () => {
    const res = await request(app).get("/api/v1/nope");

    expect(res.status).toBe(404);
    expect(res.body.message).toBe("Can't find: /api/v1/nope on this server !");
  });
});

describe("POST /api/v1/users (signup)", () => {
  const body = { name: "Test", email: "t@example.com", password: "password123", passwordConfirm: "password123" };

  it("creates a user and returns a token and cookie", async () => {
    const created = makeUser();
    User.create.mockResolvedValue(created);

    const res = await request(app).post("/api/v1/users").send(body);

    expect(res.status).toBe(201);
    expect(jwt.verify(res.body.token, process.env.JWT_SECRET).id).toBe(created._id.toString());
    expect(res.headers["set-cookie"][0]).toMatch(/^jwt=.*HttpOnly/);
  });

  it("only passes name, email and password fields to the model (no role escalation)", async () => {
    User.create.mockResolvedValue(makeUser());

    await request(app).post("/api/v1/users").send({ ...body, role: "admin" });

    expect(User.create).toHaveBeenCalledWith({
      name: body.name,
      email: body.email,
      password: body.password,
      passwordConfirm: body.passwordConfirm,
    });
  });

  it("returns 400 for a validation error", async () => {
    User.create.mockRejectedValue(
      Object.assign(new Error("v"), { name: "ValidationError", errors: { a: { message: "Passwords are not matched !" } } }),
    );

    const res = await request(app).post("/api/v1/users").send(body);

    expect(res.status).toBe(400);
    expect(res.body.message).toContain("Passwords are not matched !");
  });

  it("returns 409 for a duplicate email", async () => {
    User.create.mockRejectedValue(Object.assign(new Error("dup"), { code: 11000, keyValue: { email: body.email } }));

    const res = await request(app).post("/api/v1/users").send(body);

    expect(res.status).toBe(409);
  });
});

describe("POST /api/v1/users/login", () => {
  const user = (passwordOk) => makeUser({ password: "hash", correctPassword: jest.fn(async () => passwordOk) });

  it("logs in with correct credentials", async () => {
    const found = user(true);
    const q = query(found);
    User.findOne.mockReturnValue(q);

    const res = await request(app).post("/api/v1/users/login").send({ email: "t@example.com", password: "password123" });

    expect(res.status).toBe(200);
    expect(res.body.token).toEqual(expect.any(String));
    expect(User.findOne).toHaveBeenCalledWith({ email: "t@example.com" });
    expect(q.select).toHaveBeenCalledWith("+password");
    expect(found.correctPassword).toHaveBeenCalledWith("password123", "hash");
  });

  it("returns 401 for a wrong password", async () => {
    User.findOne.mockReturnValue(query(user(false)));

    const res = await request(app).post("/api/v1/users/login").send({ email: "t@example.com", password: "wrong" });

    expect(res.status).toBe(401);
    expect(res.body.message).toBe("Incorrect email or password !");
  });

  it("returns 401 for an unknown email", async () => {
    User.findOne.mockReturnValue(query(null));

    const res = await request(app).post("/api/v1/users/login").send({ email: "x@example.com", password: "password123" });

    expect(res.status).toBe(401);
  });

  it("returns 400 when email or password is missing", async () => {
    const res = await request(app).post("/api/v1/users/login").send({ email: "t@example.com" });

    expect(res.status).toBe(400);
    expect(User.findOne).not.toHaveBeenCalled();
  });
});

describe("protected routes (auth middleware)", () => {
  it("returns 401 without a token", async () => {
    const res = await request(app).get("/api/v1/users/me");

    expect(res.status).toBe(401);
  });

  it("returns the current user with a valid token", async () => {
    const user = makeUser({ name: "Me" });
    User.findById.mockReturnValue(query(user));

    const res = await request(app).get("/api/v1/users/me").set("Authorization", `Bearer ${tokenFor(user)}`);

    expect(res.status).toBe(200);
    expect(res.body.status).toBe("success");
    expect(User.findById).toHaveBeenCalledWith(user._id.toString());
  });

  it("returns 401 for a malformed token", async () => {
    const res = await request(app).get("/api/v1/users/me").set("Authorization", "Bearer not.a.jwt");

    expect(res.status).toBe(401);
    expect(res.body.message).toBe("Invalid token. Please log in again!");
    expect(User.findById).not.toHaveBeenCalled();
  });

  it("returns 401 for a token signed with the wrong secret", async () => {
    const user = makeUser();
    const forged = jwt.sign({ id: user._id, tokenVersion: 0 }, "some-other-secret", { expiresIn: "1d" });

    const res = await request(app).get("/api/v1/users/me").set("Authorization", `Bearer ${forged}`);

    expect(res.status).toBe(401);
  });

  it("returns 401 for an expired token", async () => {
    const user = makeUser();
    const expired = jwt.sign({ id: user._id, tokenVersion: 0 }, process.env.JWT_SECRET, { expiresIn: "-10s" });

    const res = await request(app).get("/api/v1/users/me").set("Authorization", `Bearer ${expired}`);

    expect(res.status).toBe(401);
    expect(res.body.message).toBe("Your token has expired! Please log in again.");
  });

  it("returns 401 when the user no longer exists", async () => {
    const user = makeUser();
    User.findById.mockReturnValue(query(null));

    const res = await request(app).get("/api/v1/users/me").set("Authorization", `Bearer ${tokenFor(user)}`);

    expect(res.status).toBe(401);
  });

  it("returns 401 when the password changed after the token was issued", async () => {
    const user = makeUser({ isPasswordChangedAfter: jest.fn(() => true) });
    User.findById.mockReturnValue(query(user));

    const res = await request(app).get("/api/v1/users/me").set("Authorization", `Bearer ${tokenFor(user)}`);

    expect(res.status).toBe(401);
  });

  it("returns 401 when the token version is outdated (after logout)", async () => {
    const user = makeUser({ tokenVersion: 3 });
    User.findById.mockReturnValue(query(user));

    const res = await request(app).get("/api/v1/users/me").set("Authorization", `Bearer ${tokenFor(user, 2)}`);

    expect(res.status).toBe(401);
  });

  it("restricts GET /users/:id to admins", async () => {
    const customer = makeUser();
    User.findById.mockReturnValue(query(customer));
    const forbidden = await request(app)
      .get(`/api/v1/users/${new mongoose.Types.ObjectId()}`)
      .set("Authorization", `Bearer ${tokenFor(customer)}`);
    expect(forbidden.status).toBe(403);

    const admin = makeUser({ role: "admin" });
    User.findById.mockReturnValue(query(admin));
    const allowed = await request(app)
      .get(`/api/v1/users/${admin._id}`)
      .set("Authorization", `Bearer ${tokenFor(admin)}`);
    expect(allowed.status).toBe(200);
  });

  it("GET /users/:id returns 404 for an unknown user", async () => {
    const admin = makeUser({ role: "admin" });
    User.findById.mockReturnValueOnce(query(admin)).mockReturnValueOnce(query(null));

    const res = await request(app)
      .get(`/api/v1/users/${new mongoose.Types.ObjectId()}`)
      .set("Authorization", `Bearer ${tokenFor(admin)}`);

    expect(res.status).toBe(404);
  });


  it("PATCH /users/logout increments the token version", async () => {
    const user = makeUser();
    User.findById.mockReturnValue(query(user));
    User.findByIdAndUpdate.mockResolvedValue(user);

    const res = await request(app).patch("/api/v1/users/logout").set("Authorization", `Bearer ${tokenFor(user)}`);

    expect(res.status).toBe(200);
    expect(User.findByIdAndUpdate).toHaveBeenCalledWith(user._id, { $inc: { tokenVersion: 1 } });
  });
});
