const mongoose = require("mongoose");

const bookingSchema = new mongoose.Schema(
  {
    business: {
      type: mongoose.Schema.ObjectId,
      ref: "Business",
      required: [true, "A Booking must belong to a Business!"],
    },

    customer: {
      type: mongoose.Schema.ObjectId,
      ref: "User",
      required: [true, "A Booking must belong to a Customer!"],
    },
    service: {
      type: mongoose.Schema.ObjectId,
      ref: "Service",
      required: [true, "A Booking must belong to a Service!"],
    },
    businessName: {
      type: String,
      required: [true, "Please Provide Business Name!"],
      trim: true,
    },
    serviceName: {
      type: String,
      required: [true, "Please Provide Service Name!"],
      trim: true,
    },

    duration: {
      type: Number,
      required: [true, "A Service must have a duration!"],
      min: [30, "Service duration must be at least 30 minutes!"],
      validate: {
        validator: (value) => Number.isInteger(value) && value % 30 === 0,
        message: "Service duration must be a multiple of 30 minutes!",
      },
    },

    price: {
      type: Number,
      required: [true, "A Service must have a price!"],
      min: [10, "Service price must be more than 10 pounds !"],
    },
    status: {
      type: String,
      enum: ["pending", "confirmed", "cancelled", "completed"],
      default: "pending",
    },
    startTime: {
      type: Date,
      required: [true, "A Booking must have a start time!"],
      validate: {
        validator: (value) => !Number.isNaN(value.getTime()),
        message: "Please provide a valid start time!",
      },
    },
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

bookingSchema.virtual("endTime").get(function () {
  return new Date(this.startTime.getTime() + this.duration * 60 * 1000);
});
bookingSchema.index({ customer: 1, startTime: 1 });
bookingSchema.index({ business: 1, startTime: 1 });
bookingSchema.index({ service: 1 });

const Booking = mongoose.model("Booking", bookingSchema);

module.exports = Booking;
