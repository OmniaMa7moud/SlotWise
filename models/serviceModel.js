const mongoose = require("mongoose");
const validator = require("validator");
const Business = require("../models/businessModel");
const User = require("../models/userModel");

const serviceSchema = new mongoose.Schema(
  {
    business: {
      type: mongoose.Schema.ObjectId,
      ref: "Business",
      required: [true, "A Service must belong to a Business!"],
    },
    owner: {
      type: mongoose.Schema.ObjectId,
      ref: "User",
    },

    name: {
      type: String,
      required: [true, "A Service must have a name!"],
      trim: true,
    },

    description: {
      type: String,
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

    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  },
);

// Efficiently retrieve services belonging to a business,
// especially when filtering by active status.
serviceSchema.index({ business: 1, isActive: 1 });

// we will not make "name" field unique make a new index for business + name
// To make service name unique umong same buisness only not globally (2 businesses can have same service name)
serviceSchema.index({ business: 1, name: 1 }, { unique: true });

const Service = mongoose.model("Service", serviceSchema);

module.exports = Service;
