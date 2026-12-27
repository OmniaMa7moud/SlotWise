const APIFeatures = require("../../../utils/APIFeatures");
const catchAsynch = require("../../../utils/catchAsynch");

// A chainable fake of a Mongoose query that records every call.
const fakeQuery = () => {
  const q = {};
  ["find", "sort", "select", "skip", "limit"].forEach((m) => {
    q[m] = jest.fn(() => q);
  });
  return q;
};

describe("APIFeatures", () => {
  describe("filter", () => {
    it("passes plain query params to find()", () => {
      const q = fakeQuery();

      new APIFeatures(q, { status: "pending" }).filter();

      expect(q.find).toHaveBeenCalledWith({ status: "pending" });
    });

    it("removes page, sort, limit and fields", () => {
      const q = fakeQuery();

      new APIFeatures(q, { status: "pending", page: "2", sort: "price", limit: "5", fields: "name" }).filter();

      expect(q.find).toHaveBeenCalledWith({ status: "pending" });
    });

    it("turns gte/gt/lte/lt into Mongo operators", () => {
      const q = fakeQuery();

      new APIFeatures(q, { price: { gte: "50", lt: "200" }, duration: { gt: "30", lte: "90" } }).filter();

      expect(q.find).toHaveBeenCalledWith({
        price: { $gte: "50", $lt: "200" },
        duration: { $gt: "30", $lte: "90" },
      });
    });

    it("does not mutate the original query object", () => {
      const apiQuery = { page: "2", status: "pending" };

      new APIFeatures(fakeQuery(), apiQuery).filter();

      expect(apiQuery).toEqual({ page: "2", status: "pending" });
    });
  });

  describe("sort", () => {
    it("sorts by the requested fields", () => {
      const q = fakeQuery();

      new APIFeatures(q, { sort: "-price,duration" }).sort();

      expect(q.sort).toHaveBeenCalledWith("-price duration");
    });

    it("defaults to newest first", () => {
      const q = fakeQuery();

      new APIFeatures(q, {}).sort();

      expect(q.sort).toHaveBeenCalledWith("-createdAt");
    });
  });

  describe("limitFields", () => {
    it("selects the requested fields", () => {
      const q = fakeQuery();

      new APIFeatures(q, { fields: "name,price" }).limitFields();

      expect(q.select).toHaveBeenCalledWith("name price");
    });

    it("excludes __v by default", () => {
      const q = fakeQuery();

      new APIFeatures(q, {}).limitFields();

      expect(q.select).toHaveBeenCalledWith("-__v");
    });
  });

  describe("paginate", () => {
    it("defaults to page 1 with 100 items", () => {
      const q = fakeQuery();

      new APIFeatures(q, {}).paginate();

      expect(q.skip).toHaveBeenCalledWith(0);
      expect(q.limit).toHaveBeenCalledWith(100);
    });

    it("skips (page - 1) * limit items", () => {
      const q = fakeQuery();

      new APIFeatures(q, { page: "3", limit: "10" }).paginate();

      expect(q.skip).toHaveBeenCalledWith(20);
      expect(q.limit).toHaveBeenCalledWith(10);
    });

    it("falls back to defaults for non-numeric values", () => {
      const q = fakeQuery();

      new APIFeatures(q, { page: "abc", limit: "xyz" }).paginate();

      expect(q.skip).toHaveBeenCalledWith(0);
      expect(q.limit).toHaveBeenCalledWith(100);
    });
  });

  it("supports chaining all steps", () => {
    const q = fakeQuery();

    const features = new APIFeatures(q, { status: "pending" }).filter().sort().limitFields().paginate();

    expect(features).toBeInstanceOf(APIFeatures);
    expect(features.mongooseQuery).toBe(q);
  });
});

describe("catchAsynch", () => {
  it("calls the wrapped handler with req, res and next", async () => {
    const handler = jest.fn().mockResolvedValue(undefined);
    const [req, res, next] = [{}, {}, jest.fn()];

    catchAsynch(handler)(req, res, next);

    expect(handler).toHaveBeenCalledWith(req, res, next);
    await Promise.resolve();
    expect(next).not.toHaveBeenCalled();
  });

  it("forwards a rejected promise to next(err)", async () => {
    const error = new Error("boom");
    const next = jest.fn();

    catchAsynch(async () => {
      throw error;
    })({}, {}, next);
    await new Promise(setImmediate);

    expect(next).toHaveBeenCalledWith(error);
  });
});
