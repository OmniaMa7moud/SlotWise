const mongoose = require("mongoose");

const Service = require("../../../models/serviceModel");
const Booking = require("../../../models/bookingModel");
const { validationMessages } = require("../../helpers/mongooseMocks");

const oid = () => new mongoose.Types.ObjectId();

describe("Service model", () => {
  const validData = () => ({ business: oid(), name: "Haircut", duration: 60, price: 100 });

  it("accepts valid data and defaults isActive to true", async () => {
    const service = new Service(validData());

    expect(await validationMessages(service)).toEqual([]);
    expect(service.isActive).toBe(true);
  });

  it.each(["business", "name", "duration", "price"])("requires %s", async (field) => {
    const data = validData();
    delete data[field];

    expect((await validationMessages(new Service(data))).length).toBeGreaterThan(0);
  });

  it("rejects a duration below 30 minutes", async () => {
    expect(await validationMessages(new Service({ ...validData(), duration: 15 }))).toContain(
      "Service duration must be at least 30 minutes!",
    );
  });

  it.each([45, 31, 90.5])("rejects a duration that is not a multiple of 30 (%p)", async (duration) => {
    expect(await validationMessages(new Service({ ...validData(), duration }))).toContain(
      "Service duration must be a multiple of 30 minutes!",
    );
  });

  it("accepts durations that are multiples of 30", async () => {
    for (const duration of [30, 60, 120]) {
      expect(await validationMessages(new Service({ ...validData(), duration }))).toEqual([]);
    }
  });

  it("rejects a price below 10", async () => {
    expect(await validationMessages(new Service({ ...validData(), price: 5 }))).toContain(
      "Service price must be more than 10 pounds !",
    );
  });
});

describe("Booking model", () => {
  const validData = () => ({
    business: oid(),
    customer: oid(),
    service: oid(),
    businessName: "Test Salon",
    serviceName: "Haircut",
    duration: 60,
    price: 100,
    startTime: new Date("2026-03-16T10:00:00Z"),
  });

  it("accepts valid data and defaults the status to pending", async () => {
    const booking = new Booking(validData());

    expect(await validationMessages(booking)).toEqual([]);
    expect(booking.status).toBe("pending");
  });

  it.each(["business", "customer", "service", "businessName", "serviceName", "duration", "price", "startTime"])(
    "requires %s",
    async (field) => {
      const data = validData();
      delete data[field];

      expect((await validationMessages(new Booking(data))).length).toBeGreaterThan(0);
    },
  );

  it("rejects an unknown status", async () => {
    expect((await validationMessages(new Booking({ ...validData(), status: "weird" }))).length).toBe(1);
  });

  it.each(["pending", "confirmed", "cancelled", "completed"])("accepts status %s", async (status) => {
    expect(await validationMessages(new Booking({ ...validData(), status }))).toEqual([]);
  });

  it("rejects an invalid duration and price", async () => {
    const messages = await validationMessages(new Booking({ ...validData(), duration: 45, price: 1 }));

    expect(messages).toContain("Service duration must be a multiple of 30 minutes!");
    expect(messages).toContain("Service price must be more than 10 pounds !");
  });

  describe("endTime virtual", () => {
    it("is startTime plus the duration", () => {
      const booking = new Booking({ ...validData(), duration: 90 });

      expect(booking.endTime.toISOString()).toBe("2026-03-16T11:30:00.000Z");
    });

    it("is included in toJSON without __v and id", () => {
      const json = new Booking(validData()).toJSON();

      expect(json.endTime).toBeInstanceOf(Date);
      expect(json).not.toHaveProperty("__v");
      expect(json).not.toHaveProperty("id");
    });
  });
});
