const AppError = require("../utils/appError");

const sendErrorProd = (err, res) => {
  if (err.isOperational) {
    res.status(err.statusCode).json({
      status: err.status,
      message: err.message,
    });
  } else {
    console.error("Error !!!!!", err.stack);
    res.status(500).json({
      status: "error",
      message: "something Went Wrong !",
    });
  }
};

const sendErrorDev = (err, res) => {
  res.status(err.statusCode).json({
    status: err.status,
    error: err,
    message: err.message,
    stack: err.stack,
  });
};

const handleValidationErrorDB = (err) => {
  const errors = Object.values(err.errors)
    .map((el) => el.message)
    .join(". ");
  const message = `Invalid Input Data ${errors}`;
  return new AppError(message, 400);
};

const handleDuplicateFieldsDB = (err) => {
  const field = Object.entries(err.keyValue)
    .map(([key, value]) => `${key}: ${value}`)
    .join("'.\n'");
  const message = `'${field} already exists, please enter another one !`;
  return new AppError(message, 409);
};

const handleJWTError = () => new AppError("Invalid token. Please log in again!", 401);

const handleJWTExpiredError = () =>
  new AppError("Your token has expired! Please log in again.", 401);

const handleCastErrorDB = (err) => {
  console.log("err", err);

  const message = `Invalid value '${err.value}' for field '${err.path}' !`;
  return new AppError(message, 400);
};

module.exports = (err, req, res, next) => {
  let error = err;

  error.statusCode = err.statusCode || 500; // 500 internal server error
  error.status = err.status || "error";

  // JWT errors are client errors (401) in every environment.
  if (err.name === "JsonWebTokenError") error = handleJWTError();
  if (err.name === "TokenExpiredError") error = handleJWTExpiredError();

  if (process.env.NODE_ENV === "production") {
    if (err.name === "ValidationError") error = handleValidationErrorDB(err);
    if (err.name === "CastError") error = handleCastErrorDB(err);
    if (err.code === 11000) error = handleDuplicateFieldsDB(err);

    sendErrorProd(error, res);
  } else if (process.env.NODE_ENV === "development") {
    sendErrorDev(error, res);
  } else {
    res.status(500).json({
      status: "error",
      message: "something Went Wrong !",
    });
  }
};
