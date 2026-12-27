jest.mock("nodemailer", () => ({ createTransport: jest.fn() }));

const nodemailer = require("nodemailer");

const sendEmail = require("../../../utils/email");

describe("utils/email", () => {
  const OLD_ENV = process.env;
  const sendMail = jest.fn();

  beforeEach(() => {
    process.env = {
      ...OLD_ENV,
      EMAIL_HOST: "smtp.test",
      EMAIL_PORT: "2525",
      EMAIL_USER: "user",
      EMAIL_PASS: "pass",
    };
    sendMail.mockResolvedValue(undefined);
    nodemailer.createTransport.mockReturnValue({ sendMail });
  });

  afterAll(() => {
    process.env = OLD_ENV;
  });

  it("creates a transporter from the EMAIL_* environment variables", async () => {
    await sendEmail({ email: "a@b.com", subject: "S", message: "M" });

    expect(nodemailer.createTransport).toHaveBeenCalledWith({
      host: "smtp.test",
      port: "2525",
      auth: { user: "user", pass: "pass" },
    });
  });

  it("sends a plain-text mail with the given recipient, subject and message", async () => {
    await sendEmail({ email: "a@b.com", subject: "Hello", message: "Body" });

    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({ to: "a@b.com", subject: "Hello", text: "Body", from: expect.any(String) }),
    );
  });

  it("propagates SMTP failures to the caller", async () => {
    sendMail.mockRejectedValue(new Error("SMTP down"));

    await expect(sendEmail({ email: "a@b.com", subject: "S", message: "M" })).rejects.toThrow("SMTP down");
  });
});
