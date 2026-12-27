const dotenv = require("dotenv");
dotenv.config({ path: "./.env" });

const { Worker } = require("bullmq");
const { createWorkerConnection } = require("../config/redis");

const { sendBookingConfirmationEmail } = require("../services/emailService");

const processEmailJob = async (job) => {
  console.log(`Processing email job: ${job.id}`);

  switch (job.name) {
    case "booking-confirmation":
      await sendBookingConfirmationEmail(job.data);
      break;

    default:
      throw new Error(`Unknown email job: ${job.name}`);
  }
};

const emailWorker = new Worker("emailQueue", processEmailJob, {
  connection: createWorkerConnection(),
  concurrency: 5,
});

emailWorker.on("completed", (job) => {
  console.log(`Email job ${job.id} completed`);
});

emailWorker.on("failed", (job, err) => {
  console.error(`Email job ${job?.id} failed:`, err.message);
});

emailWorker.on("error", (err) => {
  console.error("Email worker error:", err);
});

console.log("Email worker started!");

module.exports = emailWorker;
