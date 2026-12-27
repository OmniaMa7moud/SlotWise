const catchAsynch = require("../utils/catchAsynch");
const AppError = require("../utils/appError");

const Waitlist = require("../models/waitlistModel");
const Business = require("../models/businessModel");

const waitlistService = require("../src/services/waitlistService");

const { enqueueWaitlistProcessing } = require("../src/queues/bookingJobs");

// --------------------------------------------------
// Join waitlist
// --------------------------------------------------

exports.joinWaitlist = catchAsynch(async (req, res) => {
  const { service, requestedStartTime } = req.body;

  if (!service || !requestedStartTime) {
    throw new AppError("Please provide a Service ID and requested start time.", 400);
  }

  const result = await waitlistService.joinWaitlist({
    customerId: req.user._id,
    serviceId: service,
    requestedStartTime,
  });

  res.status(201).json({
    status: "success",
    message: result.immediatelyBooked
      ? "The slot was available. A pending booking has been created."
      : "You have been added to the waitlist.",
    data: result,
  });
});

// --------------------------------------------------
// Get waitlist entries
// --------------------------------------------------

exports.getWaitlist = catchAsynch(async (req, res) => {
  const entries = await Waitlist.find({
    customer: req.user._id,
  })
    .populate("service", "name duration price")
    .populate("business", "name")
    .populate("booking")
    .sort({ createdAt: -1 });

  res.status(200).json({
    status: "success",
    results: entries.length,
    data: { entries },
  });
});

// --------------------------------------------------
// Cancel waitlist entry
// --------------------------------------------------

exports.cancelWaitlistEntry = catchAsynch(async (req, res) => {
  if (req.user.role !== "customer") {
    throw new AppError("Only customers can cancel their waitlist entries.", 403);
  }

  const result = await waitlistService.cancelWaitlistEntry({
    waitlistId: req.params.id,
    customerId: req.user._id,
  });

  // If the entry was already booked, cancelling it also
  // cancelled its linked pending Booking and released the slot.
  //   if (result.cancelledBooking) {
  //     await enqueueWaitlistProcessing(result.cancelledBooking);
  //   }

  res.status(200).json({
    status: "success",
    message: "Waitlist entry cancelled successfully.",
    data: result,
  });
});

// Get all waiting entries across the owner's businesses
exports.getBusinessWaitlist = catchAsynch(async (req, res) => {
  const businessIds = await Business.distinct("_id", {
    owner: req.user._id,
  });

  const entries = await Waitlist.find({
    business: { $in: businessIds },
    status: "waiting",
  })
    .populate("customer", "name email")
    .populate("service", "name duration price")
    .populate("business", "name")
    .sort({ createdAt: -1 });

  res.status(200).json({
    status: "success",
    results: entries.length,
    data: { entries },
  });
});

exports.getMyWaitlist = catchAsynch(async (req, res, next) => {
  let filter = { _id: req.params.id };

  if (req.user.role === "customer") {
    filter.customer = req.user._id;
  } else if (req.user.role === "owner") {
    const businessIds = await Business.distinct("_id", {
      owner: req.user._id,
    });

    filter.business = { $in: businessIds };
  } else {
    return next(new AppError("You are not authorized to access this entry.", 403));
  }

  const entry = await Waitlist.findOne(filter)
    .populate("customer", "name email")
    .populate("service", "name duration price")
    .populate("business", "name")
    .populate("booking");

  if (!entry) {
    return next(new AppError("No waitlist entry found with that ID.", 404));
  }

  res.status(200).json({
    status: "success",
    data: {
      entry,
    },
  });
});
