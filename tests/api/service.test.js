// Models, the waitlist service and queue jobs are mocked: no database and no Redis.
jest.mock("../../models/userModel", () => ({ findById: jest.fn() }));
jest.mock("../../models/businessModel", () => ({ find: jest.fn(), findOne: jest.fn() }));
jest.mock("../../models/serviceModel", () => ({
  create: jest.fn(),
  find: jest.fn(),
  findById: jest.fn(),
  findByIdAndUpdate: jest.fn(),
}));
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

describe("POST /api/v1/services", () => {
  const businessId = oid();
  const body = { business: businessId.toString(), name: "Haircut", duration: 60, price: 100 };

  const arrange = ({ owned = [{ _id: businessId, isActive: true }], business = { _id: businessId } } = {}) => {
    Business.find.mockReturnValue(query(owned));
    Business.findOne.mockReturnValue(query(business));
    Service.create.mockImplementation(async (data) => ({ _id: oid(), ...data }));
  };

  it("lets the owner create a service for their active business", async () => {
    arrange();
    const { user, auth } = loginAs("owner");

    const res = await request(app).post("/api/v1/services").set(auth).send(body);

    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject(body);
    expect(Business.find).toHaveBeenCalledWith({ owner: user._id });
    expect(Business.findOne).toHaveBeenCalledWith({ _id: body.business, owner: user._id, isActive: true });
    expect(Service.create).toHaveBeenCalledWith(body);
  });

  it("returns 403 when the owner does not own the business", async () => {
    arrange({ owned: [{ _id: oid(), isActive: true }] });
    const { auth } = loginAs("owner");

    const res = await request(app).post("/api/v1/services").set(auth).send(body);

    expect(res.status).toBe(403);
    expect(res.body.message).toBe("You don't own this business.");
    expect(Service.create).not.toHaveBeenCalled();
  });

  it("returns 403 for a deactivated business", async () => {
    arrange({ owned: [{ _id: businessId, isActive: false }] });
    const { auth } = loginAs("owner");

    const res = await request(app).post("/api/v1/services").set(auth).send(body);

    expect(res.status).toBe(403);
    expect(res.body.message).toBe("You can't create a Service for Deactivated Business.");
  });

  it("returns 403 when the business lookup finds nothing", async () => {
    arrange({ business: null });
    const { auth } = loginAs("owner");

    expect((await request(app).post("/api/v1/services").set(auth).send(body)).status).toBe(403);
    expect(Service.create).not.toHaveBeenCalled();
  });

  it("is forbidden for customers (403)", async () => {
    const { auth } = loginAs("customer");

    expect((await request(app).post("/api/v1/services").set(auth).send(body)).status).toBe(403);
  });
});

describe("GET /api/v1/services", () => {
  it("shows customers only active services", async () => {
    Service.find.mockReturnValue(query([{ _id: oid() }, { _id: oid() }]));
    const { auth } = loginAs("customer");

    const res = await request(app).get("/api/v1/services").set(auth);

    expect(res.status).toBe(200);
    expect(res.body.results).toBe(2);
    expect(Service.find).toHaveBeenCalledWith({ isActive: true });
  });

  it("shows admins every service and forbids owners", async () => {
    Service.find.mockReturnValue(query([]));
    const admin = loginAs("admin");
    await request(app).get("/api/v1/services").set(admin.auth);
    expect(Service.find).toHaveBeenCalledWith({});

    const owner = loginAs("owner");
    expect((await request(app).get("/api/v1/services").set(owner.auth)).status).toBe(403);
  });

  it("GET /services/mine lists services of the owner", async () => {
    Service.find.mockReturnValue(query([]));
    const { user, auth } = loginAs("owner");

    const res = await request(app).get("/api/v1/services/mine").set(auth);

    expect(res.status).toBe(200);
    expect(Service.find).toHaveBeenCalledWith({ owner: user._id });
  });
});

describe("GET one service", () => {
  it("GET /services/:id returns the service, or 404", async () => {
    const { auth } = loginAs("customer");
    Service.findById.mockReturnValue(query({ _id: oid(), name: "Haircut" }));
    const found = await request(app).get(`/api/v1/services/${oid()}`).set(auth);
    expect(found.status).toBe(200);
    expect(found.body.data.name).toBe("Haircut");

    Service.findById.mockReturnValue(query(null));
    expect((await request(app).get(`/api/v1/services/${oid()}`).set(auth)).status).toBe(404);
  });

  it("GET /services/mine/:id checks that the owner owns the service's business", async () => {
    const { auth } = loginAs("owner");
    Service.findById.mockReturnValue(query({ _id: oid(), business: oid() }));

    Business.findOne.mockReturnValue(query({ _id: oid() }));
    expect((await request(app).get(`/api/v1/services/mine/${oid()}`).set(auth)).status).toBe(200);

    Business.findOne.mockReturnValue(query(null));
    expect((await request(app).get(`/api/v1/services/mine/${oid()}`).set(auth)).status).toBe(403);
  });
});

describe("PATCH /api/v1/services/:id", () => {
  it("lets the business owner update the service", async () => {
    const id = oid().toString();
    const { user, auth } = loginAs("owner");
    Service.findByIdAndUpdate.mockResolvedValue({ _id: id, business: oid(), price: 150 });
    Business.findOne.mockReturnValue(query({ _id: oid() }));

    const res = await request(app).patch(`/api/v1/services/${id}`).set(auth).send({ price: 150 });

    expect(res.status).toBe(200);
    expect(res.body.data.updatedDoc.price).toBe(150);
    expect(Service.findByIdAndUpdate).toHaveBeenCalledWith(id, { price: 150 }, { new: true, runValidators: true });
    expect(Business.findOne).toHaveBeenCalledWith(expect.objectContaining({ owner: user._id }));
  });

  it("returns 404 for an unknown service and 403 to a non-owner", async () => {
    const { auth } = loginAs("owner");

    Service.findByIdAndUpdate.mockResolvedValue(null);
    expect((await request(app).patch(`/api/v1/services/${oid()}`).set(auth).send({})).status).toBe(404);

    Service.findByIdAndUpdate.mockResolvedValue({ _id: oid(), business: oid() });
    Business.findOne.mockReturnValue(query(null));
    expect((await request(app).patch(`/api/v1/services/${oid()}`).set(auth).send({})).status).toBe(403);
  });

  // KNOWN BUG: same write-before-ownership-check problem as PATCH /businesses/:id.
  // This test fails until the ownership check happens before the update.
  it("does not apply the update when the user is not the owner", async () => {
    const { auth } = loginAs("owner");
    Service.findByIdAndUpdate.mockResolvedValue({ _id: oid(), business: oid() });
    Business.findOne.mockReturnValue(query(null));

    await request(app).patch(`/api/v1/services/${oid()}`).set(auth).send({ price: 1 });

    expect(Service.findByIdAndUpdate).not.toHaveBeenCalled();
  });
});

describe("PATCH /api/v1/services/:id/activate", () => {
  it("activates an inactive service for its owner", async () => {
    const doc = { _id: oid(), business: oid(), isActive: false, save: jest.fn().mockResolvedValue(undefined) };
    Service.findById.mockReturnValue(query(doc));
    Business.findOne.mockReturnValue(query({ _id: doc.business }));
    const { auth } = loginAs("owner");

    const res = await request(app).patch(`/api/v1/services/${doc._id}/activate`).set(auth);

    expect(res.status).toBe(200);
    expect(doc.isActive).toBe(true);
    expect(doc.save).toHaveBeenCalledTimes(1);
  });

  it("returns 403 to a non-owner, 403 when already active and 404 when unknown", async () => {
    const { auth } = loginAs("owner");
    const doc = { _id: oid(), business: oid(), isActive: false, save: jest.fn() };

    Service.findById.mockReturnValue(query(doc));
    Business.findOne.mockReturnValue(query(null));
    expect((await request(app).patch(`/api/v1/services/${doc._id}/activate`).set(auth)).status).toBe(403);
    expect(doc.save).not.toHaveBeenCalled();

    Service.findById.mockReturnValue(query({ ...doc, isActive: true }));
    Business.findOne.mockReturnValue(query({ _id: oid() }));
    expect((await request(app).patch(`/api/v1/services/${doc._id}/activate`).set(auth)).status).toBe(403);

    Service.findById.mockReturnValue(query(null));
    expect((await request(app).patch(`/api/v1/services/${doc._id}/activate`).set(auth)).status).toBe(404);
  });
});

describe("PATCH /api/v1/services/:id/deactivate", () => {
  it("cancels waitlist entries and bookings, then deactivates the service", async () => {
    const doc = { _id: oid(), business: oid(), isActive: true, save: jest.fn().mockResolvedValue(undefined) };
    Service.findById.mockReturnValue(query(doc));
    Business.findOne.mockReturnValue(query({ _id: doc.business }));
    const { auth } = loginAs("owner");

    const res = await request(app).patch(`/api/v1/services/${doc._id}/deactivate`).set(auth);

    expect(res.status).toBe(200);
    expect(waitlistService.cancelWaitingEntries).toHaveBeenCalledWith({ service: doc._id });
    expect(Booking.updateMany).toHaveBeenCalledWith(
      { service: doc._id, status: { $in: ["pending", "confirmed"] } },
      { $set: { status: "cancelled" } },
    );
    expect(doc.isActive).toBe(false);
    expect(doc.save).toHaveBeenCalledTimes(1);
  });

  it("returns 404 for an unknown service and 403 to a non-owner, cancelling nothing", async () => {
    const { auth } = loginAs("owner");

    Service.findById.mockReturnValue(query(null));
    expect((await request(app).patch(`/api/v1/services/${oid()}/deactivate`).set(auth)).status).toBe(404);

    Service.findById.mockReturnValue(query({ _id: oid(), business: oid(), isActive: true }));
    Business.findOne.mockReturnValue(query(null));
    expect((await request(app).patch(`/api/v1/services/${oid()}/deactivate`).set(auth)).status).toBe(403);

    expect(waitlistService.cancelWaitingEntries).not.toHaveBeenCalled();
    expect(Booking.updateMany).not.toHaveBeenCalled();
  });
});
