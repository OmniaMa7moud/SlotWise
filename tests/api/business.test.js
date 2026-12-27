// Models, the waitlist service and queue jobs are mocked: no database and no Redis.
jest.mock("../../models/userModel", () => ({ findById: jest.fn() }));
jest.mock("../../models/businessModel", () => ({
  create: jest.fn(),
  find: jest.fn(),
  findById: jest.fn(),
  findByIdAndUpdate: jest.fn(),
}));
jest.mock("../../models/serviceModel", () => ({ updateMany: jest.fn() }));
jest.mock("../../models/bookingModel", () => ({ updateMany: jest.fn() }));
jest.mock("../../src/services/waitlistService", () => ({ cancelWaitingEntries: jest.fn() }));
jest.mock("../../src/queues/bookingJobs", () => ({ enqueueWaitlistProcessing: jest.fn() }));
jest.mock("../../src/queues/emailJobs", () => ({ enqueueBookingConfirmationEmail: jest.fn() }));

const request = require("supertest");

const Business = require("../../models/businessModel");
const Service = require("../../models/serviceModel");
const Booking = require("../../models/bookingModel");
const waitlistService = require("../../src/services/waitlistService");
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

describe("POST /api/v1/businesses", () => {
  it("lets an owner create a business", async () => {
    const body = { name: "Salon", email: "s@example.com" };
    Business.create.mockResolvedValue({ _id: oid(), ...body });
    const { auth } = loginAs("owner");

    const res = await request(app).post("/api/v1/businesses").set(auth).send(body);

    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject(body);
    expect(Business.create).toHaveBeenCalledWith(body);
  });

  it("is forbidden for customers (403) and anonymous users (401)", async () => {
    const { auth } = loginAs("customer");

    expect((await request(app).post("/api/v1/businesses").set(auth).send({})).status).toBe(403);
    expect((await request(app).post("/api/v1/businesses").send({})).status).toBe(401);
    expect(Business.create).not.toHaveBeenCalled();
  });
});

describe("GET /api/v1/businesses", () => {
  it("shows customers only active businesses", async () => {
    Business.find.mockReturnValue(query([{ _id: oid() }]));
    const { auth } = loginAs("customer");

    const res = await request(app).get("/api/v1/businesses").set(auth);

    expect(res.status).toBe(200);
    expect(res.body.results).toBe(1);
    expect(Business.find).toHaveBeenCalledWith({ isActive: true });
  });

  it("shows admins every business", async () => {
    Business.find.mockReturnValue(query([]));
    const { auth } = loginAs("admin");

    await request(app).get("/api/v1/businesses").set(auth);

    expect(Business.find).toHaveBeenCalledWith({});
  });

  it("is forbidden for owners (403)", async () => {
    const { auth } = loginAs("owner");

    expect((await request(app).get("/api/v1/businesses").set(auth)).status).toBe(403);
  });
});

describe("GET /api/v1/businesses/mine", () => {
  it("lists the owner's own businesses", async () => {
    Business.find.mockReturnValue(query([{ _id: oid() }]));
    const { user, auth } = loginAs("owner");

    const res = await request(app).get("/api/v1/businesses/mine").set(auth);

    expect(res.status).toBe(200);
    expect(Business.find).toHaveBeenCalledWith({ owner: user._id });
  });
});

describe("GET /api/v1/businesses/mine/:id", () => {
  it("returns the business to its owner", async () => {
    const { user, auth } = loginAs("owner");
    Business.findById.mockReturnValue(query({ _id: oid(), owner: user._id }));

    const res = await request(app).get(`/api/v1/businesses/mine/${oid()}`).set(auth);

    expect(res.status).toBe(200);
  });

  it("returns 403 to another owner and 404 for an unknown id", async () => {
    const { auth } = loginAs("owner");
    Business.findById.mockReturnValue(query({ _id: oid(), owner: oid() }));
    expect((await request(app).get(`/api/v1/businesses/mine/${oid()}`).set(auth)).status).toBe(403);

    Business.findById.mockReturnValue(query(null));
    expect((await request(app).get(`/api/v1/businesses/mine/${oid()}`).set(auth)).status).toBe(404);
  });
});

describe("GET /api/v1/businesses/:id", () => {
  it("returns a business to a customer, or 404", async () => {
    const { auth } = loginAs("customer");
    Business.findById.mockReturnValue(query({ _id: oid(), name: "Salon" }));
    const found = await request(app).get(`/api/v1/businesses/${oid()}`).set(auth);
    expect(found.status).toBe(200);
    expect(found.body.data.name).toBe("Salon");

    Business.findById.mockReturnValue(query(null));
    expect((await request(app).get(`/api/v1/businesses/${oid()}`).set(auth)).status).toBe(404);
  });
});

describe("PATCH /api/v1/businesses/:id", () => {
  it("lets the owner update their business", async () => {
    const id = oid().toString();
    const { user, auth } = loginAs("owner");
    Business.findByIdAndUpdate.mockResolvedValue({ _id: id, name: "New", owner: user._id });

    const res = await request(app).patch(`/api/v1/businesses/${id}`).set(auth).send({ name: "New" });

    expect(res.status).toBe(200);
    expect(res.body.data.updatedDoc.name).toBe("New");
    expect(Business.findByIdAndUpdate).toHaveBeenCalledWith(id, { name: "New" }, { new: true, runValidators: true });
  });

  it("returns 404 for an unknown business", async () => {
    const { auth } = loginAs("owner");
    Business.findByIdAndUpdate.mockResolvedValue(null);

    expect((await request(app).patch(`/api/v1/businesses/${oid()}`).set(auth).send({})).status).toBe(404);
  });

  it("returns 403 to an owner of another business", async () => {
    const { auth } = loginAs("owner");
    Business.findByIdAndUpdate.mockResolvedValue({ _id: oid(), owner: oid() });

    expect((await request(app).patch(`/api/v1/businesses/${oid()}`).set(auth).send({ name: "x" })).status).toBe(403);
  });

  // KNOWN BUG: handlerFactory.updateOne writes first and checks ownership afterwards,
  // so a non-owner's changes are saved even though the response is 403.
  // This test fails until the ownership check happens before the update.
  it("does not apply the update when the user is not the owner", async () => {
    const { auth } = loginAs("owner");
    Business.findByIdAndUpdate.mockResolvedValue({ _id: oid(), owner: oid() });

    await request(app).patch(`/api/v1/businesses/${oid()}`).set(auth).send({ name: "hijacked" });

    expect(Business.findByIdAndUpdate).not.toHaveBeenCalled();
  });
});

describe("PATCH /api/v1/businesses/:id/activate", () => {
  it("re-activates the business and its services", async () => {
    const id = oid().toString();
    const doc = { _id: id, isActive: false, save: jest.fn().mockResolvedValue(undefined) };
    Service.updateMany.mockResolvedValue({ modifiedCount: 2 });
    Business.findById.mockReturnValue(query(doc));
    const { auth } = loginAs("owner");

    const res = await request(app).patch(`/api/v1/businesses/${id}/activate`).set(auth);

    expect(res.status).toBe(200);
    expect(Service.updateMany).toHaveBeenCalledWith({ business: id }, { $set: { isActive: true } });
    expect(doc.isActive).toBe(true);
    expect(doc.save).toHaveBeenCalledTimes(1);
  });

  it("returns 403 when the business is already active and 404 when unknown", async () => {
    const { auth } = loginAs("owner");
    Service.updateMany.mockResolvedValue({});

    Business.findById.mockReturnValue(query({ isActive: true, save: jest.fn() }));
    expect((await request(app).patch(`/api/v1/businesses/${oid()}/activate`).set(auth)).status).toBe(403);

    Business.findById.mockReturnValue(query(null));
    expect((await request(app).patch(`/api/v1/businesses/${oid()}/activate`).set(auth)).status).toBe(404);
  });

  it("is forbidden for customers (403)", async () => {
    const { auth } = loginAs("customer");

    expect((await request(app).patch(`/api/v1/businesses/${oid()}/activate`).set(auth)).status).toBe(403);
  });
});

describe("PATCH /api/v1/businesses/:id/deactivate", () => {
  const arrange = (user, { isActive = true } = {}) => {
    const doc = { _id: oid(), owner: user._id, isActive, save: jest.fn().mockResolvedValue(undefined) };
    Business.findById.mockReturnValue(query(doc));
    return doc;
  };

  it("cancels waitlist entries and bookings, deactivates services, then the business", async () => {
    const { user, auth } = loginAs("owner");
    const doc = arrange(user);

    const res = await request(app).patch(`/api/v1/businesses/${doc._id}/deactivate`).set(auth);

    expect(res.status).toBe(200);
    expect(waitlistService.cancelWaitingEntries).toHaveBeenCalledWith({ business: doc._id });
    expect(Booking.updateMany).toHaveBeenCalledWith(
      { business: doc._id, status: { $in: ["pending", "confirmed"] } },
      { $set: { status: "cancelled" } },
    );
    expect(Service.updateMany).toHaveBeenCalledWith({ business: doc._id }, { $set: { isActive: false } });
    expect(doc.isActive).toBe(false);
    expect(doc.save).toHaveBeenCalledTimes(1);
  });

  it("returns 404 for an unknown business without cancelling anything", async () => {
    const { auth } = loginAs("owner");
    Business.findById.mockReturnValue(query(null));

    expect((await request(app).patch(`/api/v1/businesses/${oid()}/deactivate`).set(auth)).status).toBe(404);
    expect(Booking.updateMany).not.toHaveBeenCalled();
  });

  it("returns 403 to a non-owner without cancelling anything", async () => {
    const { auth } = loginAs("owner");
    arrange({ _id: oid() }); // business belongs to somebody else

    const res = await request(app).patch(`/api/v1/businesses/${oid()}/deactivate`).set(auth);

    expect(res.status).toBe(403);
    expect(waitlistService.cancelWaitingEntries).not.toHaveBeenCalled();
    expect(Booking.updateMany).not.toHaveBeenCalled();
    expect(Service.updateMany).not.toHaveBeenCalled();
  });

  it("returns 403 when the business is already deactivated", async () => {
    const { user, auth } = loginAs("owner");
    const doc = arrange(user, { isActive: false });

    expect((await request(app).patch(`/api/v1/businesses/${doc._id}/deactivate`).set(auth)).status).toBe(403);
    expect(doc.save).not.toHaveBeenCalled();
  });
});
