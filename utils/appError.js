class AppError extends Error {
  constructor(message, statusCode) {
    super(message); // Error() constructor only takes the error message as a parameter

    this.statusCode = statusCode || 500;
    this.status = `${statusCode}`.startsWith("4") ? "fail" : "error"; // `${statusCode}` direct way to convert it to string
    this.isOperational = true; // this would be called inside any express operational error otherwise we will know it's a programming error
    Error.captureStackTrace(this, this.constructor); //StackTrace: is like the java error message + to know the error place
  }
}

module.exports = AppError;
