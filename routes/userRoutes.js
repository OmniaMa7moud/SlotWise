const express = require("express");
const userController = require("../controllers/userController");
const authController = require("../controllers/authController");

const userRouter = express.Router();
userRouter.route("/").post(authController.signup);

userRouter.route("/login").post(authController.login);
userRouter.route("/logout").patch(authController.protect, authController.logout);
userRouter.route("/forgot-password").post(authController.forgotPassword);
userRouter.route("/reset-password/:token").patch(authController.resetPassword);
userRouter.route("/update-password").patch(authController.protect, authController.updatePassword);
userRouter.route("/me").get(authController.protect, userController.getMe, userController.getUser);

userRouter
  .route("/:id")
  .get(authController.protect, authController.restrictTo("admin"), userController.getUser);
module.exports = userRouter;
