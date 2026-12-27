const {
  parseDate,
  getMonday,
  getDayName,
  timeToMinutes,
  minutesToTime,
  hasOverlap,
} = require("../../../utils/availability");

describe("availability utils", () => {
  describe("parseDate", () => {
    it("returns a UTC date for a valid YYYY-MM-DD string", () => {
      expect(parseDate("2026-03-15").toISOString()).toBe("2026-03-15T00:00:00.000Z");
    });

    it.each(["2026-3-15", "15-03-2026", "2026-03-15T10:00", "", "abc"])(
      "returns null for badly formatted input %p",
      (input) => {
        expect(parseDate(input)).toBeNull();
      },
    );

    it.each(["2026-02-30", "2026-13-01", "2026-04-31", "2025-02-29"])(
      "returns null for impossible date %s",
      (input) => {
        expect(parseDate(input)).toBeNull();
      },
    );

    it("accepts a leap day", () => {
      expect(parseDate("2028-02-29")).not.toBeNull();
    });
  });

  describe("getMonday", () => {
    it("returns the same day for a Monday", () => {
      expect(getMonday(new Date("2026-03-16T15:30:00Z")).toISOString()).toBe(
        "2026-03-16T00:00:00.000Z",
      );
    });

    it("returns the previous Monday for a Sunday", () => {
      expect(getMonday(new Date("2026-03-22T10:00:00Z")).toISOString()).toBe(
        "2026-03-16T00:00:00.000Z",
      );
    });

    it("crosses a month boundary", () => {
      // Wed 1 April 2026 -> Mon 30 March 2026
      expect(getMonday(new Date("2026-04-01T00:00:00Z")).toISOString()).toBe(
        "2026-03-30T00:00:00.000Z",
      );
    });

    it("does not mutate the input date", () => {
      const input = new Date("2026-03-18T12:00:00Z");
      getMonday(input);
      expect(input.toISOString()).toBe("2026-03-18T12:00:00.000Z");
    });
  });

  describe("getDayName", () => {
    it("returns the UTC weekday name", () => {
      expect(getDayName(new Date("2026-03-15T00:00:00Z"))).toBe("Sunday");
      expect(getDayName(new Date("2026-03-16T00:00:00Z"))).toBe("Monday");
    });
  });

  describe("timeToMinutes / minutesToTime", () => {
    it("converts HH:mm to minutes", () => {
      expect(timeToMinutes("00:00")).toBe(0);
      expect(timeToMinutes("09:30")).toBe(570);
      expect(timeToMinutes("23:59")).toBe(1439);
    });

    it("converts minutes to zero-padded HH:mm", () => {
      expect(minutesToTime(0)).toBe("00:00");
      expect(minutesToTime(65)).toBe("01:05");
      expect(minutesToTime(1439)).toBe("23:59");
    });

    it("round-trips", () => {
      expect(minutesToTime(timeToMinutes("17:45"))).toBe("17:45");
    });
  });

  describe("hasOverlap", () => {
    const base = new Date("2026-03-16T10:00:00Z").getTime();
    const min = 60 * 1000;
    // existing booking: 10:00 - 11:00
    const existing = [{ startTime: new Date(base), duration: 60 }];

    it("detects a partial overlap at the start", () => {
      expect(hasOverlap(base - 30 * min, base + 30 * min, existing)).toBe(true);
    });

    it("detects a partial overlap at the end", () => {
      expect(hasOverlap(base + 30 * min, base + 90 * min, existing)).toBe(true);
    });

    it("detects a new interval fully containing the existing one", () => {
      expect(hasOverlap(base - 30 * min, base + 90 * min, existing)).toBe(true);
    });

    it("detects a new interval inside the existing one", () => {
      expect(hasOverlap(base + 10 * min, base + 20 * min, existing)).toBe(true);
    });

    it("does not treat back-to-back intervals as overlapping", () => {
      expect(hasOverlap(base - 60 * min, base, existing)).toBe(false);
      expect(hasOverlap(base + 60 * min, base + 120 * min, existing)).toBe(false);
    });

    it("returns false when there are no existing bookings", () => {
      expect(hasOverlap(base, base + 60 * min, [])).toBe(false);
    });
  });
});
