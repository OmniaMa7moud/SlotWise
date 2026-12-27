// Models and queue jobs are mocked: no database and no Redis are involved.
jest.mock("../../models/userModel", () => ({ findById: jest.fn() }));
jest.mock("../../models/bookingModel", () => ({
  find: jest.fn(),
  findById: jest.fn(),
  findByIdAndUpdate: jest.fn(),
  findOne: jest.fn(),
  findOneAndUpdate: jest.fn(),
  create: jest.fn(),
}));
jest.mock("../../models/businessModel", () => ({ find: jest.fn(), findById: jest.fn(), findOne: jest.fn() }));
jest.mock("../../models/serviceModel", () => ({ findById: jest.fn() }));
jest.mock("../../src/queues/bookingJobs", () => ({ enqueueWaitlistProcessing: jest.fn() }));
jest.mock("../../src/queues/emailJobs", () => ({ enqueueBookingConfirmationEmail: jest.fn() }));

const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const request = require("supertest");

const User = require("../../models/userModel");
const Booking = require("../../models/bookingModel");
const Business = require("../../models/businessModel");
const Service = require("../../models/serviceModel");
const { enqueueWaitlistProcessing } = require("../../src/queues/bookingJobs");
const { enqueueBookingConfirmationEmail } = require("../../src/queues/emailJobs");
const app = require("../../app");
const { query } = require("../helpers/mongooseMocks");
const { freezeDate } = require("../helpers/fakeDate");

// "Now" is Sunday 2026-03-15 12:00 UTC; Monday 2026-03-16 is open 09:00-17:00, Tuesday is closed.
const NOW = new Date("2026-03-15T12:00:00Z");
const MONDAY_10AM = "2026-03-16T10:00:00.000Z";
const originalEnv = process.env.NODE_ENV;

beforeAll(() => {
  process.env.NODE_ENV = "production"; // see tests/api/auth.test.js
  freezeDate(NOW);
});

afterAll(() => {
  process.env.NODE_ENV = originalEnv;
  jest.useRealTimers();
});

const oid = () => new mongoose.Types.ObjectId();

// Log in as a user: the auth middleware loads them via User.findById.
const loginAs = (role) => {
  const user = {
    _id: oid(),
    role,
    tokenVersion: 0,
    isPasswordChangedAfter: jest.fn(() => false),
  };
  User.findById.mockReturnValue(query(user));
  const token = jwt.sign({ id: user._id, tokenVersion: 0 }, process.env.JWT_SECRET, { expiresIn: "1d" });
  return { user, auth: { Authorization: `Bearer ${token}` } };
};

const workingHours = [
  { day: "Monday", open: "09:00", close: "17:00", isClosed: false },
  { day: "Tuesday", isClosed: true },
];

const makeBusiness = (overrides = {}) => ({
  _id: oid(),
  name: "Test Salon",
  isActive: true,
  owner: { equals: () => true },
  workingHours,
  ...overrides,
});

const makeService = (business, overrides = {}) => ({
  _id: oid(),
  name: "Haircut",
  duration: 60,
  price: 100,
  isActive: true,
  business,
  ...overrides,
});

describe("POST /api/v1/bookings", () => {
  const arrange = ({ overlapping = null } = {}) => {
    const business = makeBusiness();
    const service = makeService(business);
    Service.findById.mockReturnValue(query(service));
    Booking.findOne.mockReturnValue(query(overlapping));
    Booking.create.mockImplementation(async (data) => ({ _id: oid(), ...data }));
    return service;
  };

  it("requires authentication", async () => {
    const res = await request(app).post("/api/v1/bookings").send({});

    expect(res.status).toBe(401);
  });

  it("creates a pending booking for the logged-in customer", async () => {
    const service = arrange();
    const { user, auth } = loginAs("customer");

    const res = await request(app)
      .post("/api/v1/bookings")
      .set(auth)
      .send({ service: service._id, date: MONDAY_10AM });

    expect(res.status).toBe(201);
    expect(res.body.data.booking).toMatchObject({
      status: "pending",
      customer: user._id.toString(),
      serviceName: "Haircut",
      businessName: "Test Salon",
      duration: 60,
      price: 100,
    });
  });

  it("returns 409 when the slot is already booked", async () => {
    const service = arrange({ overlapping: { _id: oid() } });
    const { auth } = loginAs("customer");

    const res = await request(app).post("/api/v1/bookings").set(auth).send({ service: service._id, date: MONDAY_10AM });

    expect(res.status).toBe(409);
    expect(Booking.create).not.toHaveBeenCalled();
  });

  it("returns 400 outside working hours and on closed days", async () => {
    const service = arrange();
    const { auth } = loginAs("customer");

    const early = await request(app)
      .post("/api/v1/bookings")
      .set(auth)
      .send({ service: service._id, date: "2026-03-16T07:00:00.000Z" });
    const closed = await request(app)
      .post("/api/v1/bookings")
      .set(auth)
      .send({ service: service._id, date: "2026-03-17T10:00:00.000Z" });

    expect(early.status).toBe(400);
    expect(closed.status).toBe(400);
  });

  it("returns 400 when the service or date is missing", async () => {
    const { auth } = loginAs("customer");

    const res = await request(app).post("/api/v1/bookings").set(auth).send({});

    expect(res.status).toBe(400);
  });

  it("returns 404 for an unknown service", async () => {
    Service.findById.mockReturnValue(query(null));
    const { auth } = loginAs("customer");

    const res = await request(app).post("/api/v1/bookings").set(auth).send({ service: oid(), date: MONDAY_10AM });

    expect(res.status).toBe(404);
  });
});

describe("GET /api/v1/bookings", () => {
  it("lists only the customer's own bookings", async () => {
    Booking.find.mockReturnValue(query([{ _id: oid() }, { _id: oid() }]));
    const { user, auth } = loginAs("customer");

    const res = await request(app).get("/api/v1/bookings").set(auth);

    expect(res.status).toBe(200);
    expect(res.body.results).toBe(2);
    expect(Booking.find).toHaveBeenCalledWith({ customer: user._id });
  });

  it("lists every booking for an admin", async () => {
    Booking.find.mockReturnValue(query([]));
    const { auth } = loginAs("admin");

    await request(app).get("/api/v1/bookings").set(auth);

    expect(Booking.find).toHaveBeenCalledWith({});
  });

  it("is forbidden for owners (403)", async () => {
    const { auth } = loginAs("owner");

    const res = await request(app).get("/api/v1/bookings").set(auth);

    expect(res.status).toBe(403);
  });
});

describe("GET /api/v1/bookings/mine", () => {
  it("lists bookings of the owner's businesses", async () => {
    const ids = [oid(), oid()];
    Business.find.mockReturnValue(query(ids.map((_id) => ({ _id }))));
    Booking.find.mockReturnValue(query([{ _id: oid() }]));
    const { user, auth } = loginAs("owner");

    const res = await request(app).get("/api/v1/bookings/mine").set(auth);

    expect(res.status).toBe(200);
    expect(Business.find).toHaveBeenCalledWith({ owner: user._id });
    expect(Booking.find).toHaveBeenCalledWith({ business: { $in: ids } });
  });

  it("is forbidden for customers (403)", async () => {
    const { auth } = loginAs("customer");

    expect((await request(app).get("/api/v1/bookings/mine").set(auth)).status).toBe(403);
  });
});

describe("booking status changes", () => {
  const bookingId = oid();
  const pending = (overrides = {}) => ({
    _id: bookingId,
    business: oid(),
    customer: { equals: () => true },
    status: "pending",
    ...overrides,
  });

  const arrange = (booking, { ownsBusiness = true, updatedStatus } = {}) => {
    Booking.findById.mockReturnValue(query(booking));
    Business.findOne.mockReturnValue(query(ownsBusiness ? { _id: booking.business } : null));
    Booking.findOneAndUpdate.mockResolvedValue({ _id: bookingId, status: updatedStatus });
  };

  describe("PATCH /:id/confirm", () => {
    it("lets the owner confirm and queues the confirmation email", async () => {
      arrange(pending(), { updatedStatus: "confirmed" });
      const { auth } = loginAs("owner");

      const res = await request(app).patch(`/api/v1/bookings/${bookingId}/confirm`).set(auth);

      expect(res.status).toBe(200);
      expect(res.body.data.booking.status).toBe("confirmed");
      expect(enqueueBookingConfirmationEmail).toHaveBeenCalledTimes(1);
    });

    it("is forbidden for customers (403) and changes nothing", async () => {
      arrange(pending(), { updatedStatus: "confirmed" });
      const { auth } = loginAs("customer");

      const res = await request(app).patch(`/api/v1/bookings/${bookingId}/confirm`).set(auth);

      expect(res.status).toBe(403);
      expect(Booking.findOneAndUpdate).not.toHaveBeenCalled();
      expect(enqueueBookingConfirmationEmail).not.toHaveBeenCalled();
    });

    it("returns 403 for an owner of another business", async () => {
      arrange(pending(), { ownsBusiness: false });
      const { auth } = loginAs("owner");

      expect((await request(app).patch(`/api/v1/bookings/${bookingId}/confirm`).set(auth)).status).toBe(403);
    });

    it("returns 409 when the booking is not pending", async () => {
      arrange(pending({ status: "confirmed" }));
      const { auth } = loginAs("owner");

      const res = await request(app).patch(`/api/v1/bookings/${bookingId}/confirm`).set(auth);

      expect(res.status).toBe(409);
      expect(enqueueBookingConfirmationEmail).not.toHaveBeenCalled();
    });

    it("requires authentication", async () => {
      expect((await request(app).patch(`/api/v1/bookings/${bookingId}/confirm`)).status).toBe(401);
    });
  });

  describe("PATCH /:id/reject", () => {
    it("lets the owner reject and queues waitlist processing", async () => {
      arrange(pending(), { updatedStatus: "cancelled" });
      const { auth } = loginAs("owner");

      const res = await request(app).patch(`/api/v1/bookings/${bookingId}/reject`).set(auth);

      expect(res.status).toBe(200);
      expect(res.body.data.booking.status).toBe("cancelled");
      expect(enqueueWaitlistProcessing).toHaveBeenCalledTimes(1);
    });

    it("is forbidden for customers (403)", async () => {
      const { auth } = loginAs("customer");

      expect((await request(app).patch(`/api/v1/bookings/${bookingId}/reject`).set(auth)).status).toBe(403);
      expect(enqueueWaitlistProcessing).not.toHaveBeenCalled();
    });
  });

  describe("PATCH /:id/cancel", () => {
    it("lets the customer cancel their booking and queues waitlist processing", async () => {
      arrange(pending(), { updatedStatus: "cancelled" });
      const { auth } = loginAs("customer");

      const res = await request(app).patch(`/api/v1/bookings/${bookingId}/cancel`).set(auth);

      expect(res.status).toBe(200);
      expect(res.body.message).toBe("Booking cancelled successfully");
      expect(enqueueWaitlistProcessing).toHaveBeenCalledTimes(1);
    });

    it("returns 403 for a customer who does not own the booking", async () => {
      arrange(pending({ customer: { equals: () => false } }));
      const { auth } = loginAs("customer");

      const res = await request(app).patch(`/api/v1/bookings/${bookingId}/cancel`).set(auth);

      expect(res.status).toBe(403);
      expect(enqueueWaitlistProcessing).not.toHaveBeenCalled();
    });

    it("returns 404 for an unknown booking", async () => {
      Booking.findById.mockReturnValue(query(null));
      const { auth } = loginAs("customer");

      expect((await request(app).patch(`/api/v1/bookings/${bookingId}/cancel`).set(auth)).status).toBe(404);
    });

    it("returns 400 when the booking is already completed", async () => {
      arrange(pending({ status: "completed" }));
      const { auth } = loginAs("customer");

      expect((await request(app).patch(`/api/v1/bookings/${bookingId}/cancel`).set(auth)).status).toBe(400);
    });
  });

  describe("PATCH /:id/complete", () => {
    it("lets the owner complete a confirmed booking that has ended", async () => {
      arrange(pending({ status: "confirmed", endTime: new Date(NOW.getTime() - 3600 * 1000) }), {
        updatedStatus: "completed",
      });
      const { auth } = loginAs("owner");

      const res = await request(app).patch(`/api/v1/bookings/${bookingId}/complete`).set(auth);

      expect(res.status).toBe(200);
      expect(res.body.data.booking.status).toBe("completed");
    });

    it("returns 400 before the scheduled end time", async () => {
      arrange(pending({ status: "confirmed", endTime: new Date(NOW.getTime() + 3600 * 1000) }));
      const { auth } = loginAs("owner");

      expect((await request(app).patch(`/api/v1/bookings/${bookingId}/complete`).set(auth)).status).toBe(400);
    });

    it("is forbidden for customers (403)", async () => {
      const { auth } = loginAs("customer");

      expect((await request(app).patch(`/api/v1/bookings/${bookingId}/complete`).set(auth)).status).toBe(403);
    });
  });
});

describe("GET /api/v1/bookings/:id", () => {
  const id = oid();

  it("returns the booking to the customer who owns it", async () => {
    const { user, auth } = loginAs("customer");
    Booking.findById.mockReturnValue(query({ _id: id, customer: user._id, status: "pending" }));

    const res = await request(app).get(`/api/v1/bookings/${id}`).set(auth);

    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe("pending");
  });

  it("returns 403 for another customer's booking and 404 for an unknown id", async () => {
    const { auth } = loginAs("customer");

    Booking.findById.mockReturnValue(query({ _id: id, customer: oid() }));
    expect((await request(app).get(`/api/v1/bookings/${id}`).set(auth)).status).toBe(403);

    Booking.findById.mockReturnValue(query(null));
    expect((await request(app).get(`/api/v1/bookings/${id}`).set(auth)).status).toBe(404);
  });

  it("is forbidden for owners (403)", async () => {
    const { auth } = loginAs("owner");

    expect((await request(app).get(`/api/v1/bookings/${id}`).set(auth)).status).toBe(403);
  });
});

describe("GET /api/v1/bookings/mine/:id", () => {
  const id = oid();

  it("returns the booking to the owner of its business", async () => {
    const { auth } = loginAs("owner");
    Booking.findById.mockReturnValue(query({ _id: id, business: oid() }));
    Business.findOne.mockReturnValue(query({ _id: oid() }));

    expect((await request(app).get(`/api/v1/bookings/mine/${id}`).set(auth)).status).toBe(200);
  });

  it("returns 403 when the booking belongs to someone else's business", async () => {
    const { user, auth } = loginAs("owner");
    const booking = { _id: id, business: oid() };
    Booking.findById.mockReturnValue(query(booking));
    Business.findOne.mockReturnValue(query(null));

    const res = await request(app).get(`/api/v1/bookings/mine/${id}`).set(auth);

    expect(res.status).toBe(403);
    expect(Business.findOne).toHaveBeenCalledWith({ _id: booking.business, owner: user._id });
  });
});

describe("PATCH /api/v1/bookings/:id", () => {
  it("lets the business owner update the booking", async () => {
    const id = oid().toString();
    const { auth } = loginAs("owner");
    Booking.findByIdAndUpdate.mockResolvedValue({ _id: id, business: oid(), status: "confirmed" });
    Business.findOne.mockReturnValue(query({ _id: oid() }));

    const res = await request(app).patch(`/api/v1/bookings/${id}`).set(auth).send({ status: "confirmed" });

    expect(res.status).toBe(200);
    expect(Booking.findByIdAndUpdate).toHaveBeenCalledWith(id, { status: "confirmed" }, { new: true, runValidators: true });
  });

  it("returns 404 for an unknown booking and 403 to another owner", async () => {
    const { auth } = loginAs("owner");

    Booking.findByIdAndUpdate.mockResolvedValue(null);
    expect((await request(app).patch(`/api/v1/bookings/${oid()}`).set(auth).send({})).status).toBe(404);

    Booking.findByIdAndUpdate.mockResolvedValue({ _id: oid(), business: oid() });
    Business.findOne.mockReturnValue(query(null));
    expect((await request(app).patch(`/api/v1/bookings/${oid()}`).set(auth).send({})).status).toBe(403);
  });

  // KNOWN BUG: same write-before-ownership-check problem as PATCH /businesses/:id.
  // This test fails until the ownership check happens before the update.
  it("does not apply the update when the user does not own the business", async () => {
    const { auth } = loginAs("owner");
    Booking.findByIdAndUpdate.mockResolvedValue({ _id: oid(), business: oid() });
    Business.findOne.mockReturnValue(query(null));

    await request(app).patch(`/api/v1/bookings/${oid()}`).set(auth).send({ status: "cancelled" });

    expect(Booking.findByIdAndUpdate).not.toHaveBeenCalled();
  });
});


describe("GET /api/v1/bookings/availability/:serviceId", () => {
  const arrange = ({ service, business, bookings = [] } = {}) => {
    const biz = business === undefined ? makeBusiness() : business;
    const svc = service === undefined ? makeService(biz && biz._id) : service;
    Service.findById.mockReturnValue(query(svc));
    Business.findById.mockReturnValue(query(biz));
    Booking.find.mockReturnValue(query(bookings));
    return svc;
  };

  it("requires no authentication and returns 7 days of slots", async () => {
    const service = arrange();

    const res = await request(app).get(`/api/v1/bookings/availability/${service._id}?week=2026-03-18`);

    expect(res.status).toBe(200);
    const { availability, week, timezone } = res.body.data;
    expect(timezone).toBe("UTC");
    expect(week).toEqual({ start: "2026-03-16", end: "2026-03-22" });
    expect(availability.map((d) => d.date)).toEqual([
      "2026-03-16",
      "2026-03-17",
      "2026-03-18",
      "2026-03-19",
      "2026-03-20",
      "2026-03-21",
      "2026-03-22",
    ]);
    // Monday 09:00-17:00 with a 60 min service on a 30 min grid -> 09:00 ... 16:00 = 15 slots
    expect(availability[0].slots).toHaveLength(15);
    expect(availability[0].slots[0]).toEqual({ time: "09:00", startTime: "2026-03-16T09:00:00.000Z" });
    expect(availability[0].slots.at(-1).time).toBe("16:00");
    // Closed Tuesday and days without hours have no slots
    expect(availability[1].slots).toEqual([]);
    expect(availability[2].slots).toEqual([]);
  });

  it("removes slots that overlap an existing booking", async () => {
    const service = arrange({ bookings: [{ startTime: new Date(MONDAY_10AM), duration: 60 }] });

    const res = await request(app).get(`/api/v1/bookings/availability/${service._id}?week=2026-03-16`);

    const times = res.body.data.availability[0].slots.map((s) => s.time);
    expect(times).toHaveLength(12);
    expect(times).not.toEqual(expect.arrayContaining(["09:30", "10:00", "10:30"]));
    expect(times).toEqual(expect.arrayContaining(["09:00", "11:00"]));
  });

  it("does not offer slots that are already in the past", async () => {
    const service = arrange();

    // The week of 2026-03-09 is entirely before "now"
    const res = await request(app).get(`/api/v1/bookings/availability/${service._id}?week=2026-03-09`);

    expect(res.body.data.availability.flatMap((d) => d.slots)).toEqual([]);
  });

  it("returns 400 for a missing or invalid week", async () => {
    const service = arrange();

    expect((await request(app).get(`/api/v1/bookings/availability/${service._id}`)).status).toBe(400);
    expect((await request(app).get(`/api/v1/bookings/availability/${service._id}?week=2026-02-30`)).status).toBe(400);
  });

  it("returns 404 for an unknown service or a service without a business", async () => {
    arrange({ service: null });
    expect((await request(app).get(`/api/v1/bookings/availability/${oid()}?week=2026-03-16`)).status).toBe(404);

    const service = arrange({ business: null });
    expect((await request(app).get(`/api/v1/bookings/availability/${service._id}?week=2026-03-16`)).status).toBe(404);
  });

  it("returns 400 for an inactive service or business", async () => {
    const inactiveService = arrange({ service: makeService(oid(), { isActive: false }) });
    expect(
      (await request(app).get(`/api/v1/bookings/availability/${inactiveService._id}?week=2026-03-16`)).status,
    ).toBe(400);

    const service = arrange({ business: makeBusiness({ isActive: false }) });
    expect((await request(app).get(`/api/v1/bookings/availability/${service._id}?week=2026-03-16`)).status).toBe(400);
  });
});
