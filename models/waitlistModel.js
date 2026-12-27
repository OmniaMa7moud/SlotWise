const mongoose = require("mongoose");

const waitlistSchema = new mongoose.Schema(
  {
    customer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "A waitlist entry must belong to a customer."],
    },

    business: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Business",
      required: [true, "A waitlist entry must belong to a business."],
    },

    service: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Service",
      required: [true, "A waitlist entry must reference a service."],
    },

    requestedStartTime: {
      type: Date,
      required: [true, "Please provide your requested date and time."],
    },

    status: {
      type: String,
      enum: ["waiting", "booked", "cancelled"],
      default: "waiting",
    },

    booking: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Booking",
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

// Prevent duplicate active requests from the same customer
// for the same service and exact requested time.
waitlistSchema.index(
  {
    customer: 1,
    service: 1,
    requestedStartTime: 1,
  },
  {
    unique: true,
    partialFilterExpression: {
      status: { $in: ["waiting", "booked"] },
    },
  },
);

// Find waiting entries for a business and requested slot.
waitlistSchema.index({
  business: 1,
  status: 1,
  requestedStartTime: 1,
});

// Find waiting entries for a service and requested slot.
waitlistSchema.index({
  service: 1,
  status: 1,
  requestedStartTime: 1,
});

// Retrieve a customer's waitlist history.
waitlistSchema.index({
  customer: 1,
  createdAt: -1,
});

// Find the Waitlist entry associated with a Booking.
waitlistSchema.index({ booking: 1 });

const Waitlist = mongoose.model("Waitlist", waitlistSchema);

module.exports = Waitlist;
