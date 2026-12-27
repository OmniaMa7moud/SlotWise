// Models, the waitlist service and queue jobs are mocked: no database and no Redis.
jest.mock("../../models/userModel", () => ({ findById: jest.fn() }));
jest.mock("../../models/waitlistModel", () => ({ find: jest.fn(), findOne: jest.fn() }));
jest.mock("../../models/businessModel", () => ({ distinct: jest.fn() }));
jest.mock("../../src/services/waitlistService", () => ({
  joinWaitlist: jest.fn(),
  cancelWaitlistEntry: jest.fn(),
  cancelWaitingEntries: jest.fn(),
}));
jest.mock("../../src/queues/bookingJobs", () => ({ enqueueWaitlistProcessing: jest.fn() }));
jest.mock("../../src/queues/emailJobs", () => ({ enqueueBookingConfirmationEmail: jest.fn() }));

const request = require("supertest");

const Waitlist = require("../../models/waitlistModel");
const Business = require("../../models/businessModel");
const waitlistService = require("../../src/services/waitlistService");
const waitlistController = require("../../controllers/waitlistController");
const app = require("../../app");
const { query } = require("../helpers/mongooseMocks");
const { loginAs, oid, invoke } = require("../helpers/auth");

const originalEnv = process.env.NODE_ENV;
beforeAll(() => {
  process.env.NODE_ENV = "production"; // see tests/api/auth.test.js
});
afterAll(() => {
  process.env.NODE_ENV = originalEnv;
});

const WHEN = "2026-03-16T10:00:00.000Z";

describe("POST /api/v1/waitlist", () => {
  it("requires authentication", async () => {
    expect((await request(app).post("/api/v1/waitlist").send({})).status).toBe(401);
  });

  it("is only for customers (403)", async () => {
    const { auth } = loginAs("owner");

    expect((await request(app).post("/api/v1/waitlist").set(auth).send({})).status).toBe(403);
  });

  it("returns 400 when the service or the requested time is missing", async () => {
    const { auth } = loginAs("customer");

    const noService = await request(app).post("/api/v1/waitlist").set(auth).send({ requestedStartTime: WHEN });
    const noTime = await request(app).post("/api/v1/waitlist").set(auth).send({ service: oid() });

    expect(noService.status).toBe(400);
    expect(noTime.status).toBe(400);
    expect(waitlistService.joinWaitlist).not.toHaveBeenCalled();
  });

  it("adds the customer to the waitlist", async () => {
    const serviceId = oid().toString();
    const { user, auth } = loginAs("customer");
    waitlistService.joinWaitlist.mockResolvedValue({ waitlistEntry: { status: "waiting" }, booking: null, immediatelyBooked: false });

    const res = await request(app)
      .post("/api/v1/waitlist")
      .set(auth)
      .send({ service: serviceId, requestedStartTime: WHEN });

    expect(res.status).toBe(201);
    expect(res.body.message).toBe("You have been added to the waitlist.");
    expect(waitlistService.joinWaitlist).toHaveBeenCalledWith({
      customerId: user._id,
      serviceId,
      requestedStartTime: WHEN,
    });
  });

  it("reports an immediate booking when the slot was free", async () => {
    const { auth } = loginAs("customer");
    waitlistService.joinWaitlist.mockResolvedValue({ waitlistEntry: {}, booking: { status: "pending" }, immediatelyBooked: true });

    const res = await request(app)
      .post("/api/v1/waitlist")
      .set(auth)
      .send({ service: oid(), requestedStartTime: WHEN });

    expect(res.status).toBe(201);
    expect(res.body.message).toBe("The slot was available. A pending booking has been created.");
  });
});

describe("GET /api/v1/waitlist", () => {
  it("lists the customer's own entries", async () => {
    const q = query([{ _id: oid() }, { _id: oid() }]);
    Waitlist.find.mockReturnValue(q);
    const { user, auth } = loginAs("customer");

    const res = await request(app).get("/api/v1/waitlist").set(auth);

    expect(res.status).toBe(200);
    expect(res.body.results).toBe(2);
    expect(Waitlist.find).toHaveBeenCalledWith({ customer: user._id });
    expect(q.sort).toHaveBeenCalledWith({ createdAt: -1 });
  });

  it("is forbidden for owners (403)", async () => {
    const { auth } = loginAs("owner");

    expect((await request(app).get("/api/v1/waitlist").set(auth)).status).toBe(403);
  });
});

describe("GET /api/v1/waitlist/:business", () => {
  it("lists waiting entries across the owner's businesses", async () => {
    const ids = [oid(), oid()];
    Business.distinct.mockResolvedValue(ids);
    Waitlist.find.mockReturnValue(query([{ _id: oid() }]));
    const { user, auth } = loginAs("owner");

    const res = await request(app).get(`/api/v1/waitlist/${ids[0]}`).set(auth);

    expect(res.status).toBe(200);
    expect(res.body.results).toBe(1);
    expect(Business.distinct).toHaveBeenCalledWith("_id", { owner: user._id });
    expect(Waitlist.find).toHaveBeenCalledWith({ business: { $in: ids }, status: "waiting" });
  });

  it("is forbidden for customers (403)", async () => {
    const { auth } = loginAs("customer");

    expect((await request(app).get(`/api/v1/waitlist/${oid()}`).set(auth)).status).toBe(403);
  });
});

describe("PATCH /api/v1/waitlist/:id", () => {
  it("lets the customer cancel their entry", async () => {
    const id = oid().toString();
    const { user, auth } = loginAs("customer");
    waitlistService.cancelWaitlistEntry.mockResolvedValue({ waitlistEntry: { status: "cancelled" }, cancelledBooking: null });

    const res = await request(app).patch(`/api/v1/waitlist/${id}`).set(auth);

    expect(res.status).toBe(200);
    expect(res.body.message).toBe("Waitlist entry cancelled successfully.");
    expect(waitlistService.cancelWaitlistEntry).toHaveBeenCalledWith({ waitlistId: id, customerId: user._id });
  });

  it("is forbidden for owners (403)", async () => {
    const { auth } = loginAs("owner");

    expect((await request(app).patch(`/api/v1/waitlist/${oid()}`).set(auth)).status).toBe(403);
    expect(waitlistService.cancelWaitlistEntry).not.toHaveBeenCalled();
  });
});

// getMyWaitlist is exported by the controller but not mounted on a route yet.
describe("waitlistController.getMyWaitlist (called directly)", () => {
  const entryId = oid();
  const call = (user) => invoke(waitlistController.getMyWaitlist, { user, params: { id: entryId } });

  it("lets a customer read only their own entry", async () => {
    const user = { _id: oid(), role: "customer" };
    const entry = { _id: entryId };
    Waitlist.findOne.mockReturnValue(query(entry));

    const { body } = await call(user);

    expect(Waitlist.findOne).toHaveBeenCalledWith({ _id: entryId, customer: user._id });
    expect(body).toEqual({ status: "success", data: { entry } });
  });

  it("lets an owner read entries of their own businesses", async () => {
    const user = { _id: oid(), role: "owner" };
    const ids = [oid()];
    Business.distinct.mockResolvedValue(ids);
    Waitlist.findOne.mockReturnValue(query({ _id: entryId }));

    await call(user);

    expect(Waitlist.findOne).toHaveBeenCalledWith({ _id: entryId, business: { $in: ids } });
  });

  it("returns 403 for other roles", async () => {
    const { err } = await call({ _id: oid(), role: "admin" });

    expect(err.statusCode).toBe(403);
    expect(Waitlist.findOne).not.toHaveBeenCalled();
  });

  it("returns 404 when nothing matches", async () => {
    Waitlist.findOne.mockReturnValue(query(null));

    const { err } = await call({ _id: oid(), role: "customer" });

    expect(err.statusCode).toBe(404);
  });
});
