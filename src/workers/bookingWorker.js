const dotenv = require("dotenv");
dotenv.config({ path: "./.env" });

const mongoose = require("mongoose");
const { Worker } = require("bullmq");
const { createWorkerConnection } = require("../config/redis");

const { processWaitlistSlot } = require("../services/waitlistService");

// The worker runs in its own process, so it needs its own MongoDB connection.
const db = process.env.DATABASE.replace(
  "<PASSWORD>",
  process.env.DATABASE_PASSWORD,
);

// This function decides what to do with each incoming job.
const processBookingJob = async (job) => {
  console.log(`Processing booking job: ${job.id}`);

  switch (job.name) {
    case "process-waitlist":
      return processWaitlistSlot(job.data);

    default:
      throw new Error(`Unknown booking job: ${job.name}`);
  }
};

// Connect to MongoDB first, then create the worker for bookingQueue.
const startWorker = async () => {
  await mongoose.connect(db);
  console.log("Booking worker: DB Connected Successfully!");

  const bookingWorker = new Worker("bookingQueue", processBookingJob, {
    connection: createWorkerConnection(),
    concurrency: 1,
  });

  bookingWorker.on("completed", (job, result) => {
    console.log(`Booking job ${job.id} completed:`, result);
  });

  bookingWorker.on("failed", (job, err) => {
    console.error(`Booking job ${job?.id} failed:`, err.message);
  });

  bookingWorker.on("error", (err) => {
    console.error("Booking worker error:", err);
  });

  console.log("Booking worker started!");
  return bookingWorker;
};

module.exports = startWorker().catch((err) => {
  console.error("Booking worker failed to start:", err);
  process.exit(1);
});
