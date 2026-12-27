const errorHandler = require("../../../controllers/errorControllers");
const AppError = require("../../../utils/appError");

const makeRes = () => {
  const res = {};
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  return res;
};

const originalEnv = process.env.NODE_ENV;

afterEach(() => {
  process.env.NODE_ENV = originalEnv;
  jest.restoreAllMocks();
});

describe("global error handler", () => {
  describe("production", () => {
    beforeEach(() => {
      process.env.NODE_ENV = "production";
      jest.spyOn(console, "error").mockImplementation(() => {});
      jest.spyOn(console, "log").mockImplementation(() => {});
    });

    it("sends the message and status of an operational error", () => {
      const res = makeRes();

      errorHandler(new AppError("Not found", 404), {}, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({ status: "fail", message: "Not found" });
    });

    it("hides details of unexpected (non-operational) errors", () => {
      const res = makeRes();

      errorHandler(new Error("secret db details"), {}, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({ status: "error", message: "something Went Wrong !" });
    });

    it("converts a Mongoose ValidationError into a 400", () => {
      const res = makeRes();
      const err = Object.assign(new Error("validation"), {
        name: "ValidationError",
        errors: { a: { message: "First problem" }, b: { message: "Second problem" } },
      });

      errorHandler(err, {}, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        status: "fail",
        message: "Invalid Input Data First problem. Second problem",
      });
    });

    it("converts a CastError into a 400", () => {
      const res = makeRes();
      const err = Object.assign(new Error("cast"), { name: "CastError", value: "abc", path: "_id" });

      errorHandler(err, {}, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json.mock.calls[0][0].message).toBe("Invalid value 'abc' for field '_id' !");
    });

    it("converts a duplicate key error (11000) into a 409", () => {
      const res = makeRes();
      const err = Object.assign(new Error("dup"), { code: 11000, keyValue: { email: "a@b.com" } });

      errorHandler(err, {}, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(409);
      expect(res.json.mock.calls[0][0].message).toContain("email: a@b.com already exists");
    });

    it.each([
      ["JsonWebTokenError", "Invalid token. Please log in again!"],
      ["TokenExpiredError", "Your token has expired! Please log in again."],
    ])("converts a %s into a 401", (name, message) => {
      const res = makeRes();
      const err = Object.assign(new Error("jwt"), { name });

      errorHandler(err, {}, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith({ status: "fail", message });
    });

    it("defaults to status 500 when the error has none", () => {
      const res = makeRes();
      const err = new Error("no status");
      err.isOperational = true;

      errorHandler(err, {}, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("development", () => {
    it("includes the error, message and stack", () => {
      process.env.NODE_ENV = "development";
      const res = makeRes();
      const err = new AppError("Bad input", 400);

      errorHandler(err, {}, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        status: "fail",
        error: err,
        message: "Bad input",
        stack: err.stack,
      });
    });
  });

  describe("development (JWT errors)", () => {
    it("also converts a JsonWebTokenError into a 401", () => {
      process.env.NODE_ENV = "development";
      const res = makeRes();
      const err = Object.assign(new Error("jwt malformed"), { name: "JsonWebTokenError" });

      errorHandler(err, {}, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(401);
    });
  });

  describe("any other environment (e.g. test)", () => {
    it("returns a generic 500 even for operational errors", () => {
      process.env.NODE_ENV = "test";
      const res = makeRes();

      errorHandler(new AppError("Not found", 404), {}, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({ status: "error", message: "something Went Wrong !" });
    });
  });
});
