const sendEmail = require("../../utils/email");

exports.sendBookingConfirmationEmail = async (bookingData) => {
  const headline =
    bookingData.status === "pending"
      ? "Your booking has been created and is waiting for the owner's confirmation."
      : "Your booking has been confirmed!";

  const message = `
    ${headline}

    Business: ${bookingData.businessName}
    Service: ${bookingData.serviceName}
    Date: ${bookingData.startTime}
  `;

  await sendEmail({
    email: bookingData.customerEmail,
    subject: "SlotWise - Booking Confirmation",
    message,
  });
};
