const catchAsynch = require("../utils/catchAsynch");
const User = require("../models/userModel");
const AppError = require("../utils/appError");

exports.getUser = catchAsynch(async (req, res, next) => {
  const user = await User.findById(req.params.id);
  if (!user) {
    return next(new AppError("No user found with that ID.", 404));
  }
  res.status(200).json({
    status: "success",
    data: user,
  });
});

exports.getMe = (req, res, next) => {
  req.params.id = req.user._id;
  next();
};
