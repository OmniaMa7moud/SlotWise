const fs = require("fs");
const path = require("path");
const express = require("express");
const swaggerUi = require("swagger-ui-express");
const YAML = require("yaml");
const AppError = require("./utils/appError");
const app = express();
const globalErrorHandler = require("./controllers/errorControllers");
const userRouter = require("./routes/userRoutes");
const businessRouter = require("./routes/businessRoutes");
const serviceRouter = require("./routes/serviceRoutes");
const bookingRouter = require("./routes/bookingRoutes");
const waitlistRouter = require("./routes/waitlistRoutes");

app.use(express.json());

const openApiSpec = YAML.parse(
  fs.readFileSync(path.join(__dirname, "docs", "openapi.yaml"), "utf8"),
);
app.use("/api/v1/docs", swaggerUi.serve, swaggerUi.setup(openApiSpec));

app.get("/api/v1/health", (req, res) => {
  res.status(200).json({
    status: "success",
    message: "SlotWise API is running",
  });
});

app.use("/api/v1/users", userRouter);
app.use("/api/v1/businesses", businessRouter);
app.use("/api/v1/services", serviceRouter);
app.use("/api/v1/bookings", bookingRouter);
app.use("/api/v1/waitlist", waitlistRouter);

app.use((req, res, next) => {
  next(new AppError(`Can't find: ${req.originalUrl} on this server !`, 404));
});

app.use(globalErrorHandler);
module.exports = app;
