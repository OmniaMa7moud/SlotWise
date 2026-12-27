const express = require("express");

const serviceController = require("../controllers/serviceController");
const authController = require("../controllers/authController");

const serviceRouter = express.Router();

serviceRouter
  .route("/")
  .post(
    authController.protect,
    authController.restrictTo("owner"),
    serviceController.checkBusinessId,
    serviceController.createService,
  )
  .get(
    authController.protect,
    authController.restrictTo("customer", "admin"),
    serviceController.getAllServices,
  );

serviceRouter
  .route("/mine")
  .get(authController.protect, authController.restrictTo("owner"), serviceController.getMyServices);

serviceRouter
  .route("/mine/:id")
  .get(authController.protect, authController.restrictTo("owner"), serviceController.getMyService);

serviceRouter
  .route("/:id")
  .get(
    authController.protect,
    authController.restrictTo("customer", "admin"),
    serviceController.getService,
  )
  .patch(
    authController.protect,
    authController.restrictTo("owner"),
    serviceController.updateService,
  );

serviceRouter
  .route("/:id/activate")
  .patch(
    authController.protect,
    authController.restrictTo("owner"),
    serviceController.activateService,
  );

serviceRouter
  .route("/:id/deactivate")
  .patch(
    authController.protect,
    authController.restrictTo("owner"),
    serviceController.deActivateService,
  );

module.exports = serviceRouter;
