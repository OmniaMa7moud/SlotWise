const mongoose = require("mongoose");
const validator = require("validator");
const User = require("../models/userModel");

const businessSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      unique: true,
      required: [true, "A Business must have a name!"],
      trim: true,
    },
    email: {
      type: String,
      unique: true,
      required: [true, "A Business must have an email !"],
      trim: true,
      lowercase: true,
      validate: [validator.isEmail, "Please Provide a Valid Email !"],
    },
    owner: {
      type: mongoose.Schema.ObjectId,
      required: [true, "A Business must have an owner !"],
      ref: "User",
    },

    isActive: {
      type: Boolean,
      default: true,
    },
    address: {
      street: {
        type: String,
        required: [true, "The Business address must have street name !"],
        trim: true,
      },
      city: {
        type: String,
        required: [true, "The Business address must have city name !"],
        trim: true,
      },
      country: {
        type: String,
        required: [true, "The Business address must have country name !"],
        trim: true,
      },
    },
    workingHours: {
      type: [
        {
          day: {
            type: String,
            enum: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
            required: true,
          },
          open: {
            type: String,
            required: function () {
              return !this.isClosed;
            },
            validate: [
              {
                validator: (time) => /^([01]\d|2[0-3]):[0-5]\d$/.test(time),
                message: "Opening time must be in HH:mm format (00:00 - 23:59)!",
              },
            ],
          },
          close: {
            type: String,
            required: function () {
              return !this.isClosed;
            },
            validate: [
              {
                validator: (time) => /^([01]\d|2[0-3]):[0-5]\d$/.test(time),
                message: "Opening time must be in HH:mm format (00:00 - 23:59)!",
              },

              {
                validator: function (time) {
                  if (this.isClosed || !this.open || !time) return true;

                  const toMinutes = (value) => {
                    const [hours, minutes] = value.split(":").map(Number);
                    return hours * 60 + minutes;
                  };

                  return toMinutes(time) > toMinutes(this.open);
                },
                message: "Closing time must be after opening time.",
              },
            ],
          },
          isClosed: {
            type: Boolean,
            default: false,
          },
        },
      ],
      validate: [
        {
          validator: function (value) {
            return value.length > 0;
          },
          message: "Working hours cannot be empty!",
        },
        {
          validator: function (value) {
            const days = value.map((hour) => hour.day);
            return new Set(days).size === days.length;
          },
          message: "Each weekday must appear only once!",
        },
        {
          validator: function (value) {
            return value.length === 7;
          },
          message: "You must provide working hours for all seven days!",
        },
      ],
      required: [true, "You must provide your working hours !"],
    },

    phone: { unique: true, type: String },
    description: String,
    category: String,
  },

  {
    timestamps: true,
    toJSON: {
      virtuals: true,
      transform: function (doc, ret, options) {
        delete ret.__v;
        delete ret.id;
      },
    },
    toObject: { virtuals: true },
  },
);

businessSchema.index({ owner: 1 });

const Business = mongoose.model("Business", businessSchema);

module.exports = Business;
