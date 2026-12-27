const catchAsynch = require("../utils/catchAsynch");
const User = require("../models/userModel");
const AppError = require("../utils/appError");
const jwt = require("jsonwebtoken");
const { promisify } = require("util");
const sendEmail = require("../utils/email");
const crypto = require("crypto");

const signToken = (id, tokenVersion) => {
  return jwt.sign({ id, tokenVersion }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN,
  });
};

const sendToken = (user, statusCode, res) => {
  const token = signToken(user._id, user.tokenVersion);
  const cookieOptions = {
    expires: new Date(
      Date.now() + process.env.JWT_COOKIE_EXPIRES_IN * 24 * 60 * 60 * 1000,
    ), // in millis
    httpOnly: true, // for browser not to do anything with the data except cookies
  };

  if (process.env.NODE_ENV === "production") cookieOptions.secure = true; // to encrypt the data (only tested with https in prod)

  res.cookie("jwt", token, cookieOptions);

  res.status(statusCode).json({
    status: "Success !",
    token: token,
  });
};

exports.login = catchAsynch(async (req, res, next) => {
  const { email, password } = req.body;
  if (!email || !password) {
    return next(new AppError("Please Provide email and password !", 400));
  }

  const user = await User.findOne({ email }).select("+password");
  if (!user || !(await user.correctPassword(password, user.password))) {
    return next(new AppError("Incorrect email or password !", 401));
  }

  sendToken(user, 200, res);
});

exports.logout = catchAsynch(async (req, res, next) => {
  const user = await User.findByIdAndUpdate(req.user._id, {
    $inc: { tokenVersion: 1 },
  });
  if (!user) {
    return next(
      new AppError("This User ID is not Found, please Try Again !", 401),
    );
  }

  res.status(200).json({
    status: "Success !",
    message: "You are Logged Out Successfully !",
  });
});

exports.signup = catchAsynch(async (req, res, next) => {
  const newUser = await User.create({
    name: req.body.name,
    email: req.body.email,
    password: req.body.password,
    passwordConfirm: req.body.passwordConfirm,
  });
  if (!newUser) {
    return next(new AppError("There was a problem creating the user.", 500));
  }
  sendToken(newUser, 201, res);
});

exports.protect = catchAsynch(async (req, res, next) => {
  // 1) get token and check if it's
  let token;
  if (
    req.headers.authorization &&
    req.headers.authorization.startsWith("Bearer")
  ) {
    token = req.headers.authorization.split(" ")[1];
  }
  if (!token) {
    return next(
      new AppError(
        "You are Not logged in, please log in to get the access !",
        401,
      ),
    );
  }

  // 2) Verification Token
  const decode = await promisify(jwt.verify)(token, process.env.JWT_SECRET);

  // 3) Check if user still exists
  const freshUser = await User.findById(decode.id);
  if (!freshUser) {
    return next(
      new AppError(
        "The user belongs to that token does no longer exist !",
        401,
      ),
    );
  }
  // 4) Check if user didn't change password after iat
  if (freshUser.isPasswordChangedAfter(decode.iat)) {
    return next(
      new AppError(
        "User Recently changed Password ! please log in again !",
        401,
      ),
    );
  }

  if (decode.tokenVersion !== freshUser.tokenVersion) {
    return next(new AppError("Invalid token. Please log in again.", 401));
  }

  // Grant Access to the protected Route
  req.user = freshUser;
  next();
});

exports.restrictTo = (...roles) => {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return next(
        new AppError("You have No Permission to Perform this Action !", 403),
      );
    }

    next();
  };
};

exports.forgotPassword = catchAsynch(async (req, res, next) => {
  // 1) Get user by email (email is unique)
  const user = await User.findOne({ email: req.body.email });

  if (!user) {
    return next(new AppError("No user with this email address !", 404));
  }

  // 2) Generate random reset token
  const resetToken = user.createPasswordResetToken();
  await user.save({ validateBeforeSave: false }); // save schema updates
  // 3) send it to user email
  const resetURL = `${req.protocol}://${req.get("host")}/api/v1/users/resetPassword/${resetToken}`;
  const message = `Forgot your password ? submit a PATCH request with your new password and passwordConfirm to ${resetURL}.\n If you didn't request a password reset, please ignore this email. !`;

  // handle error by try catch block here as we're not only sending an error msg to client
  try {
    await sendEmail({
      email: user.email,
      subject: "Yor Password reset Token (valid for 10 minutes only)",
      message,
    });

    res.status(200).json({
      status: "Success !",
      // token: token, // token is not encrypted so we can't send it here
      message: "Token sent By email !",
    });
  } catch (err) {
    user.passwordResetToken = undefined;
    user.passwordResetExpires = undefined;
    await user.save({ validateBeforeSave: false }); // save schema updates
    return next(
      new AppError(
        "There was an error while sending the email, please try again later !",
        500,
      ),
    );
  }
});

exports.resetPassword = catchAsynch(async (req, res, next) => {
  // 1) Get user based on the token

  const hashedToken = crypto
    .createHash("sha256")
    .update(req.params.token)
    .digest("hex");
  const user = await User.findOne({
    passwordResetToken: hashedToken,
    passwordResetExpires: { $gt: Date.now() },
  });

  // 2) If token not expired and user exists then update password and confirm
  if (!user) {
    return next(new AppError("Token is invalid or had expired !", 404));
  }
  user.password = req.body.password;
  user.passwordConfirm = req.body.passwordConfirm;
  user.passwordResetToken = undefined;
  user.passwordResetExpires = undefined;
  await user.save(); // We need Validators here

  // 3) Change passwordChangedAt proberty from user
  // 4) Log the user in, and send JWT
  sendToken(user, 200, res);
});

exports.updatePassword = catchAsynch(async (req, res, next) => {
  // 1) Get user from collection
  const user = await User.findById(req.user._id).select("+password");
  if (!user) {
    return next(new AppError("User No longer exists !", 404));
  }
  // 2) check if current password is correct
  if (!(await user.correctPassword(req.body.currentPassword, user.password))) {
    return next(new AppError("Incorrect current password !", 401));
  }
  // 3) If so, update password

  user.password = req.body.password;
  user.passwordConfirm = req.body.passwordConfirm;
  await user.save();
  // 4) log user in, send JWT
  sendToken(user, 200, res);
});
