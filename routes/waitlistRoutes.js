const express = require("express");

const authController = require("../controllers/authController");
const waitlistController = require("../controllers/waitlistController");

const waitlistRouter = express.Router();

waitlistRouter.use(authController.protect);

waitlistRouter
  .route("/")
  .post(authController.restrictTo("customer"), waitlistController.joinWaitlist)
  .get(authController.restrictTo("customer"), waitlistController.getWaitlist);

waitlistRouter
  .route("/:business")
  .get(authController.restrictTo("owner"), waitlistController.getBusinessWaitlist);

waitlistRouter
  .route("/:id")
  .patch(authController.restrictTo("customer"), waitlistController.cancelWaitlistEntry);

module.exports = waitlistRouter;
