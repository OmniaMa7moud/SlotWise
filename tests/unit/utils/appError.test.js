const AppError = require("../../../utils/appError");

describe("AppError", () => {
  it("marks 4xx errors as 'fail' and operational", () => {
    const err = new AppError("Not found", 404);

    expect(err).toBeInstanceOf(Error);
    expect(err.message).toBe("Not found");
    expect(err.statusCode).toBe(404);
    expect(err.status).toBe("fail");
    expect(err.isOperational).toBe(true);
  });

  it("marks 5xx errors as 'error'", () => {
    expect(new AppError("Boom", 500).status).toBe("error");
  });

  it("defaults the status code to 500", () => {
    expect(new AppError("Boom").statusCode).toBe(500);
  });
});
