const mongoose = require("mongoose");
const validator = require("validator");
const bcrypt = require("bcrypt");
const crypto = require("crypto");

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "A User must have a name!"], // Validator
      trim: true,
    },
    email: {
      type: String,
      unique: true,
      required: [true, "A User must have an email !"],
      trim: true,
      lowercase: true,
      validate: [validator.isEmail, "Please Provide a Valid Email !"],
    },
    role: {
      type: String,
      enum: ["customer", "admin", "owner"],
      default: "customer",
    },
    password: {
      type: String,
      required: [true, "Please Provide a Password"],
      minlength: 8,
      select: false, // Never show/visible in client responses
    },
    passwordConfirm: {
      type: String,
      required: [true, "Please confirm your password !"],
      validate: {
        validator: function (el) {
          return el === this.password;
        },
        message: "Passwords are not matched !",
      },
    },
    passwordChangedAt: Date,
    passwordResetToken: String,
    passwordResetExpires: Date,
    active: {
      type: Boolean,
      default: true,
      select: false,
    },
    tokenVersion: {
      type: Number,
      default: 0,
    },
  },

  {
    toJSON: {
      virtuals: true,
      // transform: objects accessed before returning any creation responces
      transform: function (doc, ret, options) {
        delete ret.password;
        delete ret.passwordConfirm;
        delete ret.active;
        delete ret.__v;
        delete ret.id;
        delete ret.tokenVersion;
      },
    },
    toObject: { virtuals: true },
  },
);

userSchema.pre("save", async function () {
  if (!this.isModified("password")) return;

  // Update passwordChangedAt only for existing users
  if (!this.isNew) {
    this.passwordChangedAt = Date.now() - 1000;
  }

  // Hash the password
  this.password = await bcrypt.hash(this.password, 12);

  // Remove password confirmation before saving
  this.passwordConfirm = undefined;
});

userSchema.methods.correctPassword = async function (
  candidatePassword,
  userPassword,
) {
  return await bcrypt.compare(candidatePassword, userPassword);
};

userSchema.methods.isPasswordChangedAfter = function (JWTtimestamp) {
  if (this.passwordChangedAt) {
    const changedTimeStamp = parseInt(
      this.passwordChangedAt.getTime() / 1000,
      10,
    );

    return JWTtimestamp < changedTimeStamp;
  }

  // False means no password change after JWT issuance
  return false;
};

userSchema.methods.createPasswordResetToken = function () {
  // create a random hex string of 32 chars using crypto package
  const resetToken = crypto.randomBytes(32).toString("hex");
  // save the encrypted version in DB
  this.passwordResetToken = crypto
    .createHash("sha256")
    .update(resetToken)
    .digest("hex");
  this.passwordResetExpires = Date.now() + 10 * 60 * 1000; // in millis
  // return the decrypted version
  return resetToken;
};
// Create User Model
const User = mongoose.model("User", userSchema);

module.exports = User;
