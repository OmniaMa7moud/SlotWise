const emailQueue = require("./emailQueue");
const User = require("../../models/userModel");

// The email worker has no DB connection, so everything it needs
// (including the customer's email address) is put in the job data.
exports.enqueueBookingConfirmationEmail = async (booking) => {
  const customer = await User.findById(booking.customer).select("email");

  if (!customer) return null;

  return emailQueue.add(
    "booking-confirmation",
    {
      customerEmail: customer.email,
      businessName: booking.businessName,
      serviceName: booking.serviceName,
      startTime: booking.startTime.toISOString(),
      status: booking.status,
    },
    {
      jobId: `booking-confirmation-${booking._id}-${booking.status}`,
    },
  );
};
