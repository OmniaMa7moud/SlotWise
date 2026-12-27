const mongoose = require("mongoose");

const Business = require("../../../models/businessModel");
const { validationMessages } = require("../../helpers/mongooseMocks");

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const week = () => DAYS.map((day) => ({ day, open: "09:00", close: "17:00" }));

const validData = () => ({
  name: "Test Salon",
  email: "Salon@Example.com",
  owner: new mongoose.Types.ObjectId(),
  address: { street: "1 Main St", city: "Cairo", country: "Egypt" },
  workingHours: week(),
});

describe("Business model", () => {
  it("accepts valid data and applies defaults", async () => {
    const business = new Business(validData());

    expect(await validationMessages(business)).toEqual([]);
    expect(business.email).toBe("salon@example.com");
    expect(business.isActive).toBe(true);
  });

  it.each(["name", "email", "owner", "address", "workingHours"])("requires %s", async (field) => {
    const data = validData();
    delete data[field];

    expect((await validationMessages(new Business(data))).length).toBeGreaterThan(0);
  });

  it("requires every address part", async () => {
    const data = validData();
    delete data.address.city;

    expect(await validationMessages(new Business(data))).toContain(
      "The Business address must have city name !",
    );
  });

  it("rejects an invalid email", async () => {
    expect(await validationMessages(new Business({ ...validData(), email: "bad" }))).toContain(
      "Please Provide a Valid Email !",
    );
  });

  describe("workingHours", () => {
    it("rejects an empty list", async () => {
      expect(await validationMessages(new Business({ ...validData(), workingHours: [] }))).toContain(
        "Working hours cannot be empty!",
      );
    });

    it("requires all seven days", async () => {
      const hours = week().slice(0, 6);

      expect(await validationMessages(new Business({ ...validData(), workingHours: hours }))).toContain(
        "You must provide working hours for all seven days!",
      );
    });

    it("rejects a repeated weekday", async () => {
      const hours = week();
      hours[2] = { ...hours[1] }; // Monday twice, Tuesday missing

      expect(await validationMessages(new Business({ ...validData(), workingHours: hours }))).toContain(
        "Each weekday must appear only once!",
      );
    });

    it("rejects an unknown day name", async () => {
      const hours = week();
      hours[0].day = "Funday";

      expect((await validationMessages(new Business({ ...validData(), workingHours: hours }))).length).toBeGreaterThan(0);
    });

    it("rejects a malformed time", async () => {
      const hours = week();
      hours[0].open = "9am";

      expect(await validationMessages(new Business({ ...validData(), workingHours: hours }))).toContain(
        "Opening time must be in HH:mm format (00:00 - 23:59)!",
      );
    });

    it("rejects a closing time that is not after the opening time", async () => {
      const hours = week();
      hours[0].close = "09:00";

      expect(await validationMessages(new Business({ ...validData(), workingHours: hours }))).toContain(
        "Closing time must be after opening time.",
      );
    });

    it("requires open/close unless the day is closed", async () => {
      const closed = week();
      closed[0] = { day: "Sunday", isClosed: true };
      expect(await validationMessages(new Business({ ...validData(), workingHours: closed }))).toEqual([]);

      const open = week();
      open[0] = { day: "Sunday" };
      expect((await validationMessages(new Business({ ...validData(), workingHours: open }))).length).toBeGreaterThan(0);
    });
  });
});
