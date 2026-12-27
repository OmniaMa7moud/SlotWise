const dotenv = require("dotenv");
dotenv.config({ path: "./.env" });

const bookingQueue = require("../queues/bookingQueue");
const emailQueue = require("../queues/emailQueue");

const testQueues = async () => {
  try {
    const bookingJob = await bookingQueue.add("process-waitlist", {
      businessId: "test-business",
      serviceId: "test-service",
      requestedStartTime: new Date().toISOString(),
    });

    console.log("Booking job added:", bookingJob.id);

    const emailJob = await emailQueue.add("booking-confirmation", {
      customerEmail: "test@example.com",
      businessName: "Test Business",
      serviceName: "Test Service",
      startTime: new Date().toISOString(),
    });

    console.log("Email job added:", emailJob.id);
  } catch (err) {
    console.error("Queue test failed:", err);
  } finally {
    await Promise.all([bookingQueue.close(), emailQueue.close()]);
  }
};

testQueues();
