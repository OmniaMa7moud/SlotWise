const bookingQueue = require("./bookingQueue");

exports.enqueueWaitlistProcessing = async (booking) => {
  return bookingQueue.add(
    "process-waitlist",
    {
      businessId: booking.business,
      requestedStartTime: booking.startTime.toISOString(),
    },
    {
      jobId: `waitlist-${booking.business}-${booking.startTime.getTime()}`,
    },
  );
};
