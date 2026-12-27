// The workers start themselves when required, so each test loads a fresh copy.
// BullMQ, Redis, dotenv, MongoDB and the services they call are mocked.
jest.mock("dotenv", () => ({ config: jest.fn() }));
jest.mock("bullmq", () => ({
  Worker: jest.fn().mockImplementation(() => ({ on: jest.fn() })),
}));
jest.mock("../../../src/config/redis", () => ({
  createWorkerConnection: jest.fn(() => "worker-connection"),
}));
jest.mock("../../../src/services/emailService", () => ({ sendBookingConfirmationEmail: jest.fn() }));
jest.mock("../../../src/services/waitlistService", () => ({ processWaitlistSlot: jest.fn() }));

const OLD_ENV = process.env;

beforeEach(() => {
  jest.resetModules();
  process.env = {
    ...OLD_ENV,
    DATABASE: "mongodb://host/<PASSWORD>/db",
    DATABASE_PASSWORD: "dbpass",
  };
  jest.spyOn(console, "log").mockImplementation(() => {});
  jest.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

afterAll(() => {
  process.env = OLD_ENV;
});

describe("emailWorker", () => {
  const load = () => {
    const { Worker } = require("bullmq");
    const emailService = require("../../../src/services/emailService");
    const emailWorker = require("../../../src/workers/emailWorker");
    const [queueName, processor, options] = Worker.mock.calls[0];
    return { Worker, emailService, emailWorker, queueName, processor, options };
  };

  it("listens on emailQueue with 5 concurrent jobs and the worker connection", () => {
    const { queueName, options } = load();

    expect(queueName).toBe("emailQueue");
    expect(options).toEqual({ connection: "worker-connection", concurrency: 5 });
  });

  it("sends the booking confirmation e-mail for a booking-confirmation job", async () => {
    const { processor, emailService } = load();
    const data = { customerEmail: "c@example.com" };

    await processor({ id: "1", name: "booking-confirmation", data });

    expect(emailService.sendBookingConfirmationEmail).toHaveBeenCalledWith(data);
  });

  it("fails jobs it does not know so they are not silently dropped", async () => {
    const { processor, emailService } = load();

    await expect(processor({ id: "1", name: "mystery", data: {} })).rejects.toThrow("Unknown email job: mystery");
    expect(emailService.sendBookingConfirmationEmail).not.toHaveBeenCalled();
  });

  it("propagates e-mail failures so BullMQ can retry", async () => {
    const { processor, emailService } = load();
    emailService.sendBookingConfirmationEmail.mockRejectedValueOnce(new Error("SMTP down"));

    await expect(processor({ id: "1", name: "booking-confirmation", data: {} })).rejects.toThrow("SMTP down");
  });

  it("registers completed, failed and error listeners", () => {
    const { emailWorker } = load();

    const events = emailWorker.on.mock.calls.map((call) => call[0]);
    expect(events).toEqual(["completed", "failed", "error"]);

    // The listeners only log; make sure they cope with a missing job.
    const failed = emailWorker.on.mock.calls.find((call) => call[0] === "failed")[1];
    expect(() => failed(undefined, new Error("x"))).not.toThrow();
  });
});

describe("bookingWorker", () => {
  const load = async () => {
    const mongoose = require("mongoose");
    jest.spyOn(mongoose, "connect").mockResolvedValue(undefined);
    const { Worker } = require("bullmq");
    const waitlistService = require("../../../src/services/waitlistService");

    const worker = await require("../../../src/workers/bookingWorker");
    const [queueName, processor, options] = Worker.mock.calls[0];
    return { mongoose, worker, waitlistService, queueName, processor, options };
  };

  it("connects to MongoDB with the password filled in, then starts a single-concurrency worker", async () => {
    const { mongoose, worker, queueName, options } = await load();

    expect(mongoose.connect).toHaveBeenCalledWith("mongodb://host/dbpass/db");
    expect(queueName).toBe("bookingQueue");
    expect(options).toEqual({ connection: "worker-connection", concurrency: 1 });
    expect(worker.on.mock.calls.map((call) => call[0])).toEqual(["completed", "failed", "error"]);
  });

  it("processes process-waitlist jobs with the waitlist service", async () => {
    const { processor, waitlistService } = await load();
    const data = { businessId: "b1", requestedStartTime: "2026-03-16T10:00:00.000Z" };
    waitlistService.processWaitlistSlot.mockResolvedValue({ status: "booked" });

    const result = await processor({ id: "1", name: "process-waitlist", data });

    expect(waitlistService.processWaitlistSlot).toHaveBeenCalledWith(data);
    expect(result).toEqual({ status: "booked" });
  });

  it("fails unknown jobs", async () => {
    const { processor } = await load();

    await expect(processor({ id: "1", name: "mystery", data: {} })).rejects.toThrow("Unknown booking job: mystery");
  });

  it("exits the process when it cannot connect to MongoDB", async () => {
    const mongoose = require("mongoose");
    jest.spyOn(mongoose, "connect").mockRejectedValue(new Error("no db"));
    const exit = jest.spyOn(process, "exit").mockImplementation(() => {});
    const { Worker } = require("bullmq");

    await require("../../../src/workers/bookingWorker");

    expect(exit).toHaveBeenCalledWith(1);
    expect(Worker).not.toHaveBeenCalled();
  });
});
