const dotenv = require("dotenv");
dotenv.config({ path: "./.env" });

const bookingQueue = require("../queues/bookingQueue");

// Usage:
//   node src/scripts/inspectJob.js <jobId>          -> show state + failedReason
//   node src/scripts/inspectJob.js <jobId> retry    -> retry the job if it failed
const inspectJob = async () => {
  const [jobId, action] = process.argv.slice(2);

  try {
    if (!jobId) {
      console.log("Usage: node src/scripts/inspectJob.js <jobId> [retry]");
      return;
    }

    const job = await bookingQueue.getJob(jobId);

    if (!job) {
      console.log(`Job ${jobId} not found (never added, or already removed).`);
      return;
    }

    console.log("State:", await job.getState());
    console.log("Attempts made:", job.attemptsMade);
    console.log("Failed reason:", job.failedReason);

    if (action === "retry") {
      await job.retry();
      console.log("Job moved back to the queue.");
    }
  } catch (err) {
    console.error("Inspect job failed:", err);
  } finally {
    await bookingQueue.close();
    process.exit(0);
  }
};

inspectJob();
