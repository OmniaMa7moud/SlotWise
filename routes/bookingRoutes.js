const express = require("express");

const bookingController = require("../controllers/bookingController");
const authController = require("../controllers/authController");

const bookingRouter = express.Router();

bookingRouter
  .route("/")
  .post(authController.protect, bookingController.createBooking)
  .get(
    authController.protect,
    authController.restrictTo("customer", "admin"),
    bookingController.getAllBookings,
  );
bookingRouter
  .route("/mine")
  .get(
    authController.protect,
    authController.restrictTo("owner"),
    bookingController.getMyAllBookings,
  );

bookingRouter
  .route("/mine/:id")
  .get(authController.protect, authController.restrictTo("owner"), bookingController.getMyBooking);

bookingRouter.get("/availability/:serviceId", bookingController.getServiceAvailability);

bookingRouter
  .route("/:id")
  .get(
    authController.protect,
    authController.restrictTo("customer", "admin"),
    bookingController.getBooking,
  )
  .patch(
    authController.protect,
    authController.restrictTo("owner"),
    bookingController.updateBooking,
  );

bookingRouter.route("/:id/cancel").patch(authController.protect, bookingController.cancelBooking);

bookingRouter.patch(
  "/:id/confirm",
  authController.protect,
  authController.restrictTo("owner"),
  bookingController.confirmBooking,
);
bookingRouter.patch(
  "/:id/reject",
  authController.protect,
  authController.restrictTo("owner"),
  bookingController.rejectBooking,
);
bookingRouter.patch(
  "/:id/complete",
  authController.protect,
  authController.restrictTo("owner"),
  bookingController.completeBooking,
);
module.exports = bookingRouter;
