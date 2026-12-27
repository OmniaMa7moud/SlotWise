jest.mock("bullmq", () => ({ Queue: jest.fn() }));
jest.mock("../../../src/config/redis", () => ({
  createQueueConnection: jest.fn(() => "queue-connection"),
}));

const loadQueue = (file) => {
  jest.resetModules();
  const { Queue } = require("bullmq");
  const queue = require(`../../../src/queues/${file}`);
  return { Queue, queue };
};

describe.each([
  ["bookingQueue", 3, 1000],
  ["emailQueue", 5, 2000],
])("%s", (name, attempts, delay) => {
  it("is a BullMQ queue with the same name, using the queue connection", () => {
    const { Queue, queue } = loadQueue(name);

    expect(Queue).toHaveBeenCalledTimes(1);
    expect(Queue).toHaveBeenCalledWith(name, expect.objectContaining({ connection: "queue-connection" }));
    expect(queue).toBe(Queue.mock.instances[0]);
  });

  it("retries failed jobs with exponential backoff", () => {
    const { Queue } = loadQueue(name);

    const { defaultJobOptions } = Queue.mock.calls[0][1];
    expect(defaultJobOptions.attempts).toBe(attempts);
    expect(defaultJobOptions.backoff).toEqual({ type: "exponential", delay });
  });

  it("cleans up finished jobs (24h for completed, 7 days for failed)", () => {
    const { Queue } = loadQueue(name);

    const { defaultJobOptions } = Queue.mock.calls[0][1];
    expect(defaultJobOptions.removeOnComplete).toEqual({ age: 24 * 60 * 60, count: 1000 });
    expect(defaultJobOptions.removeOnFail).toEqual({ age: 7 * 24 * 60 * 60 });
  });
});
