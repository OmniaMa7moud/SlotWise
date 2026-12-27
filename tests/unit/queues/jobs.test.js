jest.mock("../../../src/queues/bookingQueue", () => ({ add: jest.fn() }));
jest.mock("../../../src/queues/emailQueue", () => ({ add: jest.fn() }));
jest.mock("../../../models/userModel", () => ({ findById: jest.fn() }));

const bookingQueue = require("../../../src/queues/bookingQueue");
const emailQueue = require("../../../src/queues/emailQueue");
const User = require("../../../models/userModel");
const { enqueueWaitlistProcessing } = require("../../../src/queues/bookingJobs");
const { enqueueBookingConfirmationEmail } = require("../../../src/queues/emailJobs");
const { query } = require("../../helpers/mongooseMocks");

describe("enqueueWaitlistProcessing", () => {
  it("adds a process-waitlist job with a deterministic job id", async () => {
    const booking = { business: "biz1", startTime: new Date("2026-03-16T10:00:00Z") };
    bookingQueue.add.mockResolvedValue({ id: "job1" });

    const job = await enqueueWaitlistProcessing(booking);

    expect(bookingQueue.add).toHaveBeenCalledWith(
      "process-waitlist",
      { businessId: "biz1", requestedStartTime: "2026-03-16T10:00:00.000Z" },
      { jobId: `waitlist-biz1-${booking.startTime.getTime()}` },
    );
    expect(job).toEqual({ id: "job1" });
  });

  it("uses the same job id for the same slot so duplicates collapse", async () => {
    const startTime = new Date("2026-03-16T10:00:00Z");

    await enqueueWaitlistProcessing({ business: "biz1", startTime });
    await enqueueWaitlistProcessing({ business: "biz1", startTime: new Date(startTime) });

    const ids = bookingQueue.add.mock.calls.map((call) => call[2].jobId);
    expect(ids[0]).toBe(ids[1]);
  });
});

describe("enqueueBookingConfirmationEmail", () => {
  const booking = {
    _id: "b1",
    customer: "c1",
    businessName: "Salon",
    serviceName: "Haircut",
    startTime: new Date("2026-03-16T10:00:00Z"),
    status: "pending",
  };

  it("puts everything the worker needs, including the customer's e-mail, in the job", async () => {
    const q = query({ email: "c@example.com" });
    User.findById.mockReturnValue(q);
    emailQueue.add.mockResolvedValue({ id: "job2" });

    const job = await enqueueBookingConfirmationEmail(booking);

    expect(User.findById).toHaveBeenCalledWith("c1");
    expect(q.select).toHaveBeenCalledWith("email");
    expect(emailQueue.add).toHaveBeenCalledWith(
      "booking-confirmation",
      {
        customerEmail: "c@example.com",
        businessName: "Salon",
        serviceName: "Haircut",
        startTime: "2026-03-16T10:00:00.000Z",
        status: "pending",
      },
      { jobId: "booking-confirmation-b1-pending" },
    );
    expect(job).toEqual({ id: "job2" });
  });

  it("uses a different job id per booking status", async () => {
    User.findById.mockReturnValue(query({ email: "c@example.com" }));

    await enqueueBookingConfirmationEmail({ ...booking, status: "pending" });
    await enqueueBookingConfirmationEmail({ ...booking, status: "confirmed" });

    const ids = emailQueue.add.mock.calls.map((call) => call[2].jobId);
    expect(ids).toEqual(["booking-confirmation-b1-pending", "booking-confirmation-b1-confirmed"]);
  });

  it("does nothing when the customer no longer exists", async () => {
    User.findById.mockReturnValue(query(null));

    expect(await enqueueBookingConfirmationEmail(booking)).toBeNull();
    expect(emailQueue.add).not.toHaveBeenCalled();
  });
});
