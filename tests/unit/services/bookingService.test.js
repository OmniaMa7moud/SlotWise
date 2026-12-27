jest.mock("../../../models/bookingModel", () => ({
  findById: jest.fn(),
  findOne: jest.fn(),
  findOneAndUpdate: jest.fn(),
  updateMany: jest.fn(),
  create: jest.fn(),
}));
jest.mock("../../../models/businessModel", () => ({ findOne: jest.fn() }));
jest.mock("../../../models/serviceModel", () => ({ findById: jest.fn() }));

const mongoose = require("mongoose");

const Booking = require("../../../models/bookingModel");
const Business = require("../../../models/businessModel");
const Service = require("../../../models/serviceModel");
const bookingService = require("../../../src/services/bookingService");
const { query, rejection } = require("../../helpers/mongooseMocks");

// "Now" is Sunday 2026-03-15 12:00 UTC; Monday 2026-03-16 is inside the sample working hours.
const NOW = new Date("2026-03-15T12:00:00Z");
const MONDAY_10AM = "2026-03-16T10:00:00.000Z";

const oid = () => new mongoose.Types.ObjectId();
const equalsTo = (result) => ({ equals: jest.fn(() => result) });

const workingHours = [
  { day: "Monday", open: "09:00", close: "17:00", isClosed: false },
  { day: "Tuesday", open: "09:00", close: "17:00", isClosed: true },
];

const makeBusiness = (overrides = {}) => ({
  _id: oid(),
  name: "Test Salon",
  isActive: true,
  owner: equalsTo(true),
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

beforeAll(() => {
  jest.useFakeTimers({ now: NOW });
});

afterAll(() => {
  jest.useRealTimers();
});

describe("bookingService (models mocked)", () => {
  describe("createBooking", () => {
    const customerId = oid();

    const arrange = ({ business = makeBusiness(), service, overlapping = null } = {}) => {
      const svc = service || makeService(business);
      Service.findById.mockReturnValue(query(svc));
      Booking.findOne.mockReturnValue(query(overlapping));
      // Like Mongoose: an array in -> an array of documents out.
      Booking.create.mockImplementation(async (data) =>
        Array.isArray(data) ? data.map((d) => ({ _id: oid(), ...d })) : { _id: oid(), ...data },
      );
      return { business, svc };
    };

    it("creates a pending booking using data from the service and business", async () => {
      const { business, svc } = arrange();

      const booking = await bookingService.createBooking({
        customerId,
        serviceId: svc._id.toString(),
        startTime: MONDAY_10AM,
        user: { role: "customer" },
      });

      expect(Booking.create).toHaveBeenCalledWith({
        customer: customerId,
        business: business._id,
        businessName: "Test Salon",
        service: svc._id,
        serviceName: "Haircut",
        startTime: new Date(MONDAY_10AM),
        duration: 60,
        price: 100,
        status: "pending",
      });
      expect(booking.status).toBe("pending");
    });

    it("runs every query inside the given session and creates with an array", async () => {
      const { svc } = arrange();
      const session = { id: "session" };

      const booking = await bookingService.createBooking({
        customerId,
        serviceId: svc._id,
        startTime: MONDAY_10AM,
        user: { role: "customer" },
        session,
      });

      expect(Service.findById.mock.results[0].value.session).toHaveBeenCalledWith(session);
      expect(Booking.findOne.mock.results[0].value.session).toHaveBeenCalledWith(session);
      expect(Booking.create).toHaveBeenCalledWith([expect.objectContaining({ status: "pending" })], { session });
      expect(booking.status).toBe("pending");
    });

    it("builds the overlap query for the requested interval", async () => {
      const { business, svc } = arrange();

      await bookingService.createBooking({ customerId, serviceId: svc._id, startTime: MONDAY_10AM, user: {} });

      expect(Booking.findOne).toHaveBeenCalledWith(
        expect.objectContaining({
          business: business._id,
          status: { $in: ["pending", "confirmed"] },
          startTime: { $lt: new Date("2026-03-16T11:00:00.000Z") },
        }),
      );
    });

    it("rejects an invalid customer id (400)", async () => {
      const err = await rejection(
        bookingService.createBooking({ customerId: "nope", serviceId: oid(), startTime: MONDAY_10AM }),
      );

      expect(err.statusCode).toBe(400);
      expect(err.message).toBe("Invalid customer ID.");
    });

    it("rejects a missing service id or start time (400)", async () => {
      const noService = await rejection(bookingService.createBooking({ customerId, startTime: MONDAY_10AM }));
      const noTime = await rejection(bookingService.createBooking({ customerId, serviceId: oid() }));

      expect(noService.statusCode).toBe(400);
      expect(noTime.statusCode).toBe(400);
    });

    it("rejects an invalid service id (400) without querying", async () => {
      const err = await rejection(
        bookingService.createBooking({ customerId, serviceId: "bad", startTime: MONDAY_10AM }),
      );

      expect(err.message).toBe("Invalid Service ID.");
      expect(Service.findById).not.toHaveBeenCalled();
    });

    it("returns 404 when the service or its business does not exist", async () => {
      Service.findById.mockReturnValue(query(null));
      const noService = await rejection(
        bookingService.createBooking({ customerId, serviceId: oid(), startTime: MONDAY_10AM }),
      );

      Service.findById.mockReturnValue(query(makeService(null)));
      const noBusiness = await rejection(
        bookingService.createBooking({ customerId, serviceId: oid(), startTime: MONDAY_10AM }),
      );

      expect(noService.statusCode).toBe(404);
      expect(noBusiness.statusCode).toBe(404);
    });

    it("returns 403 when the service or the business is deactivated", async () => {
      arrange({ service: makeService(makeBusiness(), { isActive: false }) });
      const inactiveService = await rejection(
        bookingService.createBooking({ customerId, serviceId: oid(), startTime: MONDAY_10AM }),
      );

      arrange({ business: makeBusiness({ isActive: false }) });
      const inactiveBusiness = await rejection(
        bookingService.createBooking({ customerId, serviceId: oid(), startTime: MONDAY_10AM }),
      );

      expect(inactiveService.statusCode).toBe(403);
      expect(inactiveBusiness.statusCode).toBe(403);
    });

    it("returns 403 when an owner books on a business they do not own", async () => {
      arrange({ business: makeBusiness({ owner: equalsTo(false) }) });

      const err = await rejection(
        bookingService.createBooking({
          customerId,
          serviceId: oid(),
          startTime: MONDAY_10AM,
          user: { role: "owner", _id: oid() },
        }),
      );

      expect(err.statusCode).toBe(403);
    });

    it("lets the owner book on their own business", async () => {
      arrange();

      await expect(
        bookingService.createBooking({
          customerId,
          serviceId: oid(),
          startTime: MONDAY_10AM,
          user: { role: "owner", _id: oid() },
        }),
      ).resolves.toBeDefined();
    });

    it("propagates working-hours errors (closed day, past time)", async () => {
      arrange();

      const closed = await rejection(
        bookingService.createBooking({ customerId, serviceId: oid(), startTime: "2026-03-17T10:00:00.000Z" }),
      );
      const past = await rejection(
        bookingService.createBooking({ customerId, serviceId: oid(), startTime: "2026-03-14T10:00:00.000Z" }),
      );

      expect(closed.message).toBe("Business is closed on this day.");
      expect(past.message).toBe("Booking start time must be in the future.");
      expect(Booking.create).not.toHaveBeenCalled();
    });

    it("returns 409 when the slot overlaps another booking and does not create", async () => {
      arrange({ overlapping: { _id: oid() } });

      const err = await rejection(
        bookingService.createBooking({ customerId, serviceId: oid(), startTime: MONDAY_10AM }),
      );

      expect(err.statusCode).toBe(409);
      expect(Booking.create).not.toHaveBeenCalled();
    });
  });

  describe("cancelBooking", () => {
    const userId = oid();
    const booking = (overrides = {}) => ({
      _id: oid(),
      business: oid(),
      customer: equalsTo(true),
      status: "pending",
      ...overrides,
    });

    const arrange = (bk, { ownsBusiness = true, updated = { status: "cancelled" } } = {}) => {
      Booking.findById.mockReturnValue(query(bk));
      Business.findOne.mockReturnValue(query(ownsBusiness ? { _id: bk && bk.business } : null));
      Booking.findOneAndUpdate.mockResolvedValue(updated);
    };

    it("lets the customer cancel their own booking", async () => {
      const bk = booking();
      arrange(bk);

      const result = await bookingService.cancelBooking({ bookingId: bk._id, userId, userRole: "customer" });

      expect(result).toEqual({ status: "cancelled" });
      expect(Booking.findOneAndUpdate).toHaveBeenCalledWith(
        { _id: bk._id, status: { $in: ["pending", "confirmed"] } },
        { $set: { status: "cancelled" } },
        { new: true, runValidators: true },
      );
      expect(bk.customer.equals).toHaveBeenCalledWith(userId);
    });

    it("lets the business owner cancel", async () => {
      const bk = booking({ status: "confirmed" });
      arrange(bk);

      await expect(
        bookingService.cancelBooking({ bookingId: bk._id, userId, userRole: "owner" }),
      ).resolves.toEqual({ status: "cancelled" });
      expect(Business.findOne).toHaveBeenCalledWith({ _id: bk.business, owner: userId });
    });

    it("passes the session to the queries and the update", async () => {
      const bk = booking();
      arrange(bk);
      const session = { id: "s" };

      await bookingService.cancelBooking({ bookingId: bk._id, userId, userRole: "customer", session });

      expect(Booking.findById.mock.results[0].value.session).toHaveBeenCalledWith(session);
      expect(Booking.findOneAndUpdate).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        expect.objectContaining({ session }),
      );
    });

    it("returns 404 for an unknown booking", async () => {
      arrange(null);

      const err = await rejection(bookingService.cancelBooking({ bookingId: oid(), userId, userRole: "customer" }));

      expect(err.statusCode).toBe(404);
    });

    it("returns 403 for a customer who does not own the booking", async () => {
      arrange(booking({ customer: equalsTo(false) }));

      const err = await rejection(bookingService.cancelBooking({ bookingId: oid(), userId, userRole: "customer" }));

      expect(err.statusCode).toBe(403);
      expect(Booking.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it("returns 403 for an owner of another business", async () => {
      arrange(booking(), { ownsBusiness: false });

      const err = await rejection(bookingService.cancelBooking({ bookingId: oid(), userId, userRole: "owner" }));

      expect(err.statusCode).toBe(403);
    });

    it("returns 403 for any other role", async () => {
      arrange(booking());

      const err = await rejection(bookingService.cancelBooking({ bookingId: oid(), userId, userRole: "admin" }));

      expect(err.statusCode).toBe(403);
    });

    it.each(["cancelled", "completed"])("returns 400 when the booking is already %s", async (status) => {
      arrange(booking({ status }));

      const err = await rejection(bookingService.cancelBooking({ bookingId: oid(), userId, userRole: "customer" }));

      expect(err.statusCode).toBe(400);
      expect(Booking.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it("returns 409 when the status changed between the read and the update", async () => {
      arrange(booking(), { updated: null });

      const err = await rejection(bookingService.cancelBooking({ bookingId: oid(), userId, userRole: "customer" }));

      expect(err.statusCode).toBe(409);
    });
  });

  describe("cancelBookings (bulk)", () => {
    it("only touches pending and confirmed bookings matching the filter", async () => {
      const q = query({ modifiedCount: 2 });
      Booking.updateMany.mockReturnValue(q);
      const filter = { business: oid() };

      const result = await bookingService.cancelBookings(filter);

      expect(Booking.updateMany).toHaveBeenCalledWith(
        { ...filter, status: { $in: ["pending", "confirmed"] } },
        { $set: { status: "cancelled" } },
      );
      expect(result).toEqual({ modifiedCount: 2 });
      expect(q.session).not.toHaveBeenCalled();
    });

    it("uses the session when given", async () => {
      const q = query({ modifiedCount: 0 });
      Booking.updateMany.mockReturnValue(q);
      const session = { id: "s" };

      await bookingService.cancelBookings({}, session);

      expect(q.session).toHaveBeenCalledWith(session);
    });
  });

  describe.each([
    ["confirmBooking", "confirmed", "confirm"],
    ["rejectBooking", "cancelled", "reject"],
  ])("%s", (fn, newStatus) => {
    const ownerId = oid();
    const arrange = (bk, { ownsBusiness = true, updated = { status: newStatus } } = {}) => {
      Booking.findById.mockReturnValue(query(bk));
      Business.findOne.mockReturnValue(query(ownsBusiness ? { _id: oid() } : null));
      Booking.findOneAndUpdate.mockResolvedValue(updated);
    };
    const pending = () => ({ _id: oid(), business: oid(), status: "pending" });

    it(`moves a pending booking to ${newStatus}`, async () => {
      const bk = pending();
      arrange(bk);

      const result = await bookingService[fn]({ bookingId: bk._id, ownerId });

      expect(result).toEqual({ status: newStatus });
      expect(Business.findOne).toHaveBeenCalledWith({ _id: bk.business, owner: ownerId });
      expect(Booking.findOneAndUpdate).toHaveBeenCalledWith(
        { _id: bk._id, status: "pending" },
        { $set: { status: newStatus } },
        { new: true, runValidators: true },
      );
    });

    it("passes the session through", async () => {
      arrange(pending());
      const session = { id: "s" };

      await bookingService[fn]({ bookingId: oid(), ownerId, session });

      expect(Booking.findById.mock.results[0].value.session).toHaveBeenCalledWith(session);
      expect(Booking.findOneAndUpdate).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        expect.objectContaining({ session }),
      );
    });

    it("returns 404 for an unknown booking", async () => {
      arrange(null);

      expect((await rejection(bookingService[fn]({ bookingId: oid(), ownerId }))).statusCode).toBe(404);
    });

    it("returns 403 when the user does not own the business", async () => {
      arrange(pending(), { ownsBusiness: false });

      expect((await rejection(bookingService[fn]({ bookingId: oid(), ownerId }))).statusCode).toBe(403);
    });

    it.each(["confirmed", "cancelled", "completed"])("returns 409 when the booking is %s", async (status) => {
      arrange({ ...pending(), status });

      expect((await rejection(bookingService[fn]({ bookingId: oid(), ownerId }))).statusCode).toBe(409);
      expect(Booking.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it("returns 409 when the status changed between the read and the update", async () => {
      arrange(pending(), { updated: null });

      expect((await rejection(bookingService[fn]({ bookingId: oid(), ownerId }))).statusCode).toBe(409);
    });
  });

  describe("completeBooking", () => {
    const ownerId = oid();
    const confirmed = (overrides = {}) => ({
      _id: oid(),
      business: oid(),
      status: "confirmed",
      endTime: new Date(NOW.getTime() - 60 * 60 * 1000), // ended an hour ago
      ...overrides,
    });
    const arrange = (bk, { ownsBusiness = true, updated = { status: "completed" } } = {}) => {
      Booking.findById.mockReturnValue(query(bk));
      Business.findOne.mockReturnValue(query(ownsBusiness ? { _id: oid() } : null));
      Booking.findOneAndUpdate.mockResolvedValue(updated);
    };

    it("completes a confirmed booking whose end time has passed", async () => {
      const bk = confirmed();
      arrange(bk);

      const result = await bookingService.completeBooking({ bookingId: bk._id, ownerId });

      expect(result).toEqual({ status: "completed" });
      expect(Booking.findOneAndUpdate).toHaveBeenCalledWith(
        { _id: bk._id, status: "confirmed" },
        { $set: { status: "completed" } },
        { new: true, runValidators: true },
      );
    });

    it("returns 404 for an unknown booking", async () => {
      arrange(null);

      expect((await rejection(bookingService.completeBooking({ bookingId: oid(), ownerId }))).statusCode).toBe(404);
    });

    it("returns 403 when the user does not own the business", async () => {
      arrange(confirmed(), { ownsBusiness: false });

      expect((await rejection(bookingService.completeBooking({ bookingId: oid(), ownerId }))).statusCode).toBe(403);
    });

    it.each(["pending", "cancelled", "completed"])("returns 409 when the booking is %s", async (status) => {
      arrange(confirmed({ status }));

      expect((await rejection(bookingService.completeBooking({ bookingId: oid(), ownerId }))).statusCode).toBe(409);
    });

    it("returns 400 before the scheduled end time", async () => {
      arrange(confirmed({ endTime: new Date(NOW.getTime() + 60 * 60 * 1000) }));

      const err = await rejection(bookingService.completeBooking({ bookingId: oid(), ownerId }));

      expect(err.statusCode).toBe(400);
      expect(Booking.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it("returns 409 when the status changed between the read and the update", async () => {
      arrange(confirmed(), { updated: null });

      expect((await rejection(bookingService.completeBooking({ bookingId: oid(), ownerId }))).statusCode).toBe(409);
    });
  });
});
