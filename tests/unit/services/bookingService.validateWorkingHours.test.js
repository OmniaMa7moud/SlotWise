const { validateWorkingHours } = require("../../../src/services/bookingService");

// "Now" is Sunday 2026-03-15 12:00 UTC. Bookings below are in the following week.
const NOW = new Date("2026-03-15T12:00:00Z");

const workingHours = [
  { day: "Monday", open: "09:00", close: "17:00", isClosed: false },
  { day: "Tuesday", open: "09:00", close: "17:00", isClosed: true },
];

describe("bookingService.validateWorkingHours", () => {
  beforeAll(() => {
    jest.useFakeTimers().setSystemTime(NOW);
  });

  afterAll(() => {
    jest.useRealTimers();
  });

  it("returns start and end dates for a valid booking", () => {
    const { bookingDate, bookingEnd } = validateWorkingHours(
      "2026-03-16T10:00:00Z",
      60,
      workingHours,
    );

    expect(bookingDate.toISOString()).toBe("2026-03-16T10:00:00.000Z");
    expect(bookingEnd.toISOString()).toBe("2026-03-16T11:00:00.000Z");
  });

  it("accepts a booking that ends exactly at closing time", () => {
    expect(() => validateWorkingHours("2026-03-16T16:00:00Z", 60, workingHours)).not.toThrow();
  });

  it.each([
    ["invalid date", "not-a-date", 60, "Invalid booking start time.", 400],
    ["start in the past", "2026-03-14T10:00:00Z", 60, "Booking start time must be in the future.", 400],
    [
      "spanning midnight",
      "2026-03-16T23:30:00Z",
      60,
      "Booking cannot extend beyond the business day.",
      400,
    ],
    ["closed day (isClosed)", "2026-03-17T10:00:00Z", 60, "Business is closed on this day.", 400],
    ["day with no working hours", "2026-03-18T10:00:00Z", 60, "Business is closed on this day.", 400],
    [
      "before opening",
      "2026-03-16T08:00:00Z",
      60,
      "Booking must be within business working hours.",
      400,
    ],
    [
      "ending after closing",
      "2026-03-16T16:30:00Z",
      60,
      "Booking must be within business working hours.",
      400,
    ],
  ])("rejects %s", (_name, startTime, duration, message, statusCode) => {
    expect.assertions(2);
    try {
      validateWorkingHours(startTime, duration, workingHours);
    } catch (err) {
      expect(err.message).toBe(message);
      expect(err.statusCode).toBe(statusCode);
    }
  });
});
