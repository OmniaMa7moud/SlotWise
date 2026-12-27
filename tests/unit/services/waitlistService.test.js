jest.mock("../../../models/waitlistModel", () => ({
  create: jest.fn(),
  find: jest.fn(),
  findOne: jest.fn(),
  updateMany: jest.fn(),
}));
jest.mock("../../../models/serviceModel", () => ({ findById: jest.fn() }));
jest.mock("../../../src/services/bookingService", () => ({
  getBookingContext: jest.fn(),
  createBooking: jest.fn(),
  cancelBooking: jest.fn(),
}));
jest.mock("../../../src/queues/emailJobs", () => ({ enqueueBookingConfirmationEmail: jest.fn() }));

const mongoose = require("mongoose");

const Waitlist = require("../../../models/waitlistModel");
const Service = require("../../../models/serviceModel");
const bookingService = require("../../../src/services/bookingService");
const { enqueueBookingConfirmationEmail } = require("../../../src/queues/emailJobs");
const waitlistService = require("../../../src/services/waitlistService");
const AppError = require("../../../utils/appError");
const { query, rejection } = require("../../helpers/mongooseMocks");

const oid = () => new mongoose.Types.ObjectId();
const WHEN = "2026-03-16T10:00:00.000Z";

// A fake client session whose transaction simply runs the callback.
let session;
beforeEach(() => {
  session = {
    withTransaction: jest.fn(async (fn) => fn()),
    endSession: jest.fn(async () => {}),
  };
  jest.spyOn(mongoose, "startSession").mockResolvedValue(session);
});

describe("waitlistService.joinWaitlist", () => {
  const customerId = oid();
  const serviceId = oid();
  const business = { _id: oid(), name: "Salon", isActive: true };
  const service = { _id: oid(), isActive: true, business };
  const newEntry = () => ({ _id: oid(), status: "waiting", save: jest.fn().mockResolvedValue(undefined) });
  const join = () => waitlistService.joinWaitlist({ customerId, serviceId, requestedStartTime: WHEN });

  it("creates a booking immediately when the slot is free", async () => {
    const entry = newEntry();
    const booking = { _id: oid() };
    bookingService.getBookingContext.mockResolvedValue({ service, business });
    Waitlist.create.mockResolvedValue([entry]);
    bookingService.createBooking.mockResolvedValue(booking);

    const result = await join();

    expect(bookingService.getBookingContext).toHaveBeenCalledWith(serviceId, new Date(WHEN), null, session);
    expect(Waitlist.create).toHaveBeenCalledWith(
      [
        {
          customer: customerId,
          business: business._id,
          service: service._id,
          requestedStartTime: new Date(WHEN),
          status: "waiting",
        },
      ],
      { session },
    );
    expect(bookingService.createBooking).toHaveBeenCalledWith({
      customerId,
      serviceId,
      startTime: new Date(WHEN),
      session,
    });
    expect(entry.status).toBe("booked");
    expect(entry.booking).toBe(booking._id);
    expect(entry.save).toHaveBeenCalledWith({ session });
    expect(enqueueBookingConfirmationEmail).toHaveBeenCalledWith(booking);
    expect(result).toEqual({ waitlistEntry: entry, booking, immediatelyBooked: true });
    expect(session.endSession).toHaveBeenCalledTimes(1);
  });

  describe("when the slot is already taken (409)", () => {
    beforeEach(() => {
      bookingService.getBookingContext.mockRejectedValue(new AppError("taken", 409));
      Service.findById.mockReturnValue(query(service));
    });

    it("only adds the customer to the waitlist", async () => {
      const entry = newEntry();
      Waitlist.create.mockResolvedValue([entry]);

      const result = await join();

      expect(result).toEqual({ waitlistEntry: entry, booking: null, immediatelyBooked: false });
      expect(entry.status).toBe("waiting");
      expect(bookingService.createBooking).not.toHaveBeenCalled();
      expect(enqueueBookingConfirmationEmail).not.toHaveBeenCalled();
      expect(Service.findById.mock.results[0].value.session).toHaveBeenCalledWith(session);
    });

    it("returns 404 when the service or its business is missing", async () => {
      Service.findById.mockReturnValue(query(null));
      expect((await rejection(join())).statusCode).toBe(404);

      Service.findById.mockReturnValue(query({ ...service, business: null }));
      expect((await rejection(join())).statusCode).toBe(404);
      expect(Waitlist.create).not.toHaveBeenCalled();
    });

    it("returns 403 when the service or business is deactivated", async () => {
      Service.findById.mockReturnValue(query({ ...service, isActive: false }));
      expect((await rejection(join())).statusCode).toBe(403);

      Service.findById.mockReturnValue(query({ ...service, business: { ...business, isActive: false } }));
      expect((await rejection(join())).statusCode).toBe(403);
    });
  });

  it("rethrows any other error from the booking context (e.g. closed day)", async () => {
    bookingService.getBookingContext.mockRejectedValue(new AppError("Business is closed on this day.", 400));

    const err = await rejection(join());

    expect(err.statusCode).toBe(400);
    expect(Waitlist.create).not.toHaveBeenCalled();
    expect(session.endSession).toHaveBeenCalledTimes(1);
  });

  it("rejects invalid customer or service ids (400)", async () => {
    const badCustomer = await rejection(
      waitlistService.joinWaitlist({ customerId: "bad", serviceId, requestedStartTime: WHEN }),
    );
    const badService = await rejection(
      waitlistService.joinWaitlist({ customerId, serviceId: "bad", requestedStartTime: WHEN }),
    );

    expect(badCustomer.statusCode).toBe(400);
    expect(badService.statusCode).toBe(400);
    expect(bookingService.getBookingContext).not.toHaveBeenCalled();
    expect(session.endSession).toHaveBeenCalledTimes(2);
  });

  it("rejects an invalid start time (400)", async () => {
    const err = await rejection(
      waitlistService.joinWaitlist({ customerId, serviceId, requestedStartTime: "not-a-date" }),
    );

    expect(err.statusCode).toBe(400);
    expect(err.message).toBe("Invalid requested start time.");
  });
});

describe("waitlistService.processWaitlistSlot", () => {
  const businessId = oid();
  const job = { businessId, requestedStartTime: WHEN };

  const makeEntry = () => ({
    _id: oid(),
    customer: oid(),
    service: oid(),
    requestedStartTime: new Date(WHEN),
    status: "waiting",
    save: jest.fn().mockResolvedValue(undefined),
  });

  // Waitlist.find returns the entries; Waitlist.findOne re-reads them one by one.
  const arrange = (entries, reread = entries) => {
    Waitlist.find.mockReturnValue(query(entries));
    reread.forEach((entry) => Waitlist.findOne.mockReturnValueOnce(query(entry)));
  };

  it("rejects an invalid business id or start time (400)", async () => {
    const badBusiness = await rejection(waitlistService.processWaitlistSlot({ ...job, businessId: "bad" }));
    const badTime = await rejection(waitlistService.processWaitlistSlot({ ...job, requestedStartTime: "x" }));

    expect(badBusiness.statusCode).toBe(400);
    expect(badTime.statusCode).toBe(400);
    expect(Waitlist.find).not.toHaveBeenCalled();
  });

  it("reports nothing to do when nobody is waiting", async () => {
    arrange([]);

    const result = await waitlistService.processWaitlistSlot(job);

    expect(result).toEqual({ status: "no-booking-created", checkedEntries: 0 });
    expect(Waitlist.find).toHaveBeenCalledWith({
      business: businessId,
      requestedStartTime: new Date(WHEN),
      status: "waiting",
    });
    expect(Waitlist.find.mock.results[0].value.sort).toHaveBeenCalledWith({ createdAt: 1, _id: 1 });
  });

  it("books the first waiting customer and queues their confirmation email", async () => {
    const entry = makeEntry();
    const booking = { _id: oid() };
    arrange([entry]);
    bookingService.createBooking.mockResolvedValue(booking);

    const result = await waitlistService.processWaitlistSlot(job);

    expect(result).toEqual({ status: "booked", waitlistId: entry._id, bookingId: booking._id });
    expect(bookingService.createBooking).toHaveBeenCalledWith({
      customerId: entry.customer,
      serviceId: entry.service,
      startTime: entry.requestedStartTime,
      session,
    });
    expect(entry.status).toBe("booked");
    expect(entry.booking).toBe(booking._id);
    expect(entry.save).toHaveBeenCalledWith({ session });
    expect(enqueueBookingConfirmationEmail).toHaveBeenCalledWith(booking);
    expect(session.endSession).toHaveBeenCalledTimes(1);
  });

  it("stops after the first successful booking", async () => {
    const [first, second] = [makeEntry(), makeEntry()];
    arrange([first, second], [first]);
    bookingService.createBooking.mockResolvedValue({ _id: oid() });

    await waitlistService.processWaitlistSlot(job);

    expect(bookingService.createBooking).toHaveBeenCalledTimes(1);
    expect(second.status).toBe("waiting");
  });

  it("keeps an entry waiting when the slot is occupied again (409) and tries the next one", async () => {
    const [first, second] = [makeEntry(), makeEntry()];
    const booking = { _id: oid() };
    arrange([first, second]);
    bookingService.createBooking
      .mockRejectedValueOnce(new AppError("taken", 409))
      .mockResolvedValueOnce(booking);

    const result = await waitlistService.processWaitlistSlot(job);

    expect(first.status).toBe("waiting");
    expect(first.save).not.toHaveBeenCalled();
    expect(result).toEqual({ status: "booked", waitlistId: second._id, bookingId: booking._id });
    expect(session.endSession).toHaveBeenCalledTimes(2);
  });

  it("reports no booking when every entry hits a 409", async () => {
    const entries = [makeEntry(), makeEntry()];
    arrange(entries);
    bookingService.createBooking.mockRejectedValue(new AppError("taken", 409));

    const result = await waitlistService.processWaitlistSlot(job);

    expect(result).toEqual({ status: "no-booking-created", checkedEntries: 2 });
    expect(enqueueBookingConfirmationEmail).not.toHaveBeenCalled();
  });

  it.each([403, 404])("cancels an entry that is no longer eligible (%i) and moves on", async (statusCode) => {
    const [first, second] = [makeEntry(), makeEntry()];
    const booking = { _id: oid() };
    arrange([first, second]);
    bookingService.createBooking
      .mockRejectedValueOnce(new AppError("gone", statusCode))
      .mockResolvedValueOnce(booking);

    const result = await waitlistService.processWaitlistSlot(job);

    expect(first.status).toBe("cancelled");
    expect(first.save).toHaveBeenCalledWith({ session });
    expect(result.bookingId).toBe(booking._id);
  });

  it("skips an entry that is no longer waiting when re-read inside the transaction", async () => {
    const entry = makeEntry();
    arrange([entry], [null]);

    const result = await waitlistService.processWaitlistSlot(job);

    expect(bookingService.createBooking).not.toHaveBeenCalled();
    expect(result).toEqual({ status: "no-booking-created", checkedEntries: 1 });
  });

  it("rethrows unexpected errors and still ends the session", async () => {
    arrange([makeEntry()]);
    bookingService.createBooking.mockRejectedValue(new AppError("boom", 500));

    const err = await rejection(waitlistService.processWaitlistSlot(job));

    expect(err.statusCode).toBe(500);
    expect(session.endSession).toHaveBeenCalledTimes(1);
  });
});

describe("waitlistService.cancelWaitingEntries", () => {
  it("cancels only waiting entries matching the filter", async () => {
    const q = query({ modifiedCount: 3 });
    Waitlist.updateMany.mockReturnValue(q);
    const filter = { business: oid() };

    const result = await waitlistService.cancelWaitingEntries(filter);

    expect(Waitlist.updateMany).toHaveBeenCalledWith(
      { ...filter, status: "waiting" },
      { $set: { status: "cancelled" } },
    );
    expect(result).toEqual({ modifiedCount: 3 });
    expect(q.session).not.toHaveBeenCalled();
  });

  it("uses the session when given", async () => {
    const q = query({});
    Waitlist.updateMany.mockReturnValue(q);
    const s = { id: "s" };

    await waitlistService.cancelWaitingEntries({}, s);

    expect(q.session).toHaveBeenCalledWith(s);
  });
});

describe("waitlistService.cancelWaitlistEntry", () => {
  const waitlistId = oid();
  const customerId = oid();
  const cancel = () => waitlistService.cancelWaitlistEntry({ waitlistId, customerId });
  const makeEntry = (overrides = {}) => ({
    status: "waiting",
    booking: null,
    save: jest.fn().mockResolvedValue(undefined),
    ...overrides,
  });

  it("cancels a waiting entry without touching any booking", async () => {
    const entry = makeEntry();
    Waitlist.findOne.mockReturnValue(query(entry));

    const result = await cancel();

    expect(Waitlist.findOne).toHaveBeenCalledWith({ _id: waitlistId, customer: customerId });
    expect(entry.status).toBe("cancelled");
    expect(entry.save).toHaveBeenCalledWith({ session });
    expect(bookingService.cancelBooking).not.toHaveBeenCalled();
    expect(result).toEqual({ waitlistEntry: entry, cancelledBooking: null });
    expect(session.endSession).toHaveBeenCalledTimes(1);
  });

  it("also cancels the linked booking of a booked entry", async () => {
    const bookingId = oid();
    const entry = makeEntry({ status: "booked", booking: bookingId });
    const cancelled = { _id: bookingId, status: "cancelled" };
    Waitlist.findOne.mockReturnValue(query(entry));
    bookingService.cancelBooking.mockResolvedValue(cancelled);

    const result = await cancel();

    expect(bookingService.cancelBooking).toHaveBeenCalledWith({
      bookingId,
      userId: customerId,
      userRole: "customer",
      session,
    });
    expect(entry.status).toBe("cancelled");
    expect(result.cancelledBooking).toBe(cancelled);
  });

  it("returns 404 when the entry does not exist or belongs to someone else", async () => {
    Waitlist.findOne.mockReturnValue(query(null));

    expect((await rejection(cancel())).statusCode).toBe(404);
    expect(session.endSession).toHaveBeenCalledTimes(1);
  });

  it("returns 400 when the entry is already cancelled", async () => {
    Waitlist.findOne.mockReturnValue(query(makeEntry({ status: "cancelled" })));

    expect((await rejection(cancel())).statusCode).toBe(400);
  });

  it("does not mark the entry cancelled if cancelling the booking fails", async () => {
    const entry = makeEntry({ status: "booked", booking: oid() });
    Waitlist.findOne.mockReturnValue(query(entry));
    bookingService.cancelBooking.mockRejectedValue(new AppError("This booking cannot be cancelled!", 400));

    const err = await rejection(cancel());

    expect(err.statusCode).toBe(400);
    expect(entry.status).toBe("booked");
    expect(entry.save).not.toHaveBeenCalled();
  });
});
