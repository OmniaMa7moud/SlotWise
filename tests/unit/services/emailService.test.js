jest.mock("../../../utils/email", () => jest.fn());

const sendEmail = require("../../../utils/email");
const { sendBookingConfirmationEmail } = require("../../../src/services/emailService");

describe("emailService.sendBookingConfirmationEmail", () => {
  const data = {
    customerEmail: "c@example.com",
    businessName: "Salon",
    serviceName: "Haircut",
    startTime: "2026-03-16T10:00:00.000Z",
    status: "pending",
  };

  it("tells the customer a pending booking waits for the owner's confirmation", async () => {
    await sendBookingConfirmationEmail(data);

    const options = sendEmail.mock.calls[0][0];
    expect(options.email).toBe("c@example.com");
    expect(options.subject).toBe("SlotWise - Booking Confirmation");
    expect(options.message).toContain("waiting for the owner's confirmation");
  });

  it("tells the customer a confirmed booking is confirmed", async () => {
    await sendBookingConfirmationEmail({ ...data, status: "confirmed" });

    const { message } = sendEmail.mock.calls[0][0];
    expect(message).toContain("Your booking has been confirmed!");
    expect(message).not.toContain("waiting for the owner's confirmation");
  });

  it("includes the business, service and date", async () => {
    await sendBookingConfirmationEmail(data);

    const { message } = sendEmail.mock.calls[0][0];
    expect(message).toContain("Business: Salon");
    expect(message).toContain("Service: Haircut");
    expect(message).toContain("Date: 2026-03-16T10:00:00.000Z");
  });

  it("propagates sending failures so the queue can retry", async () => {
    sendEmail.mockRejectedValueOnce(new Error("SMTP down"));

    await expect(sendBookingConfirmationEmail(data)).rejects.toThrow("SMTP down");
  });
});
