const express = require("express");
const businessController = require("../controllers/businessController");
const authController = require("../controllers/authController");

const businessRouter = express.Router();
businessRouter
  .route("/")
  .post(
    authController.protect,
    authController.restrictTo("owner"),
    businessController.createBusiness,
  )
  .get(
    authController.protect,
    authController.restrictTo("customer", "admin"),
    businessController.getAllBusinesses,
  );

businessRouter
  .route("/mine")
  .get(
    authController.protect,
    authController.restrictTo("owner"),
    businessController.getMyBusinesses,
  );
businessRouter
  .route("/mine/:id")
  .get(
    authController.protect,
    authController.restrictTo("owner"),
    businessController.getMyBusiness,
  );

businessRouter
  .route("/:id")
  .get(authController.protect, authController.restrictTo("customer", "admin"), businessController.getBusiness)
  .patch(
    authController.protect,
    authController.restrictTo("owner"),
    businessController.updateBusiness,
  );

businessRouter
  .route("/:id/activate")
  .patch(
    authController.protect,
    authController.restrictTo("owner"),
    businessController.activateBusiness,
  );

businessRouter
  .route("/:id/deactivate")
  .patch(
    authController.protect,
    authController.restrictTo("owner"),
    businessController.deActivateBusiness,
  );

module.exports = businessRouter;
