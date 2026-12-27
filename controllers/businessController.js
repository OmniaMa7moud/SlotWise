const Business = require("../models/businessModel");
const Service = require("../models/serviceModel");
const factory = require("../controllers/handlerFactory");
const AppError = require("../utils/appError");
const catchAsynch = require("../utils/catchAsynch");
const bookingController = require("./bookingController");
const waitlistService = require("../src/services/waitlistService");
const { findByIdAndUpdate } = require("../models/userModel");

exports.createBusiness = factory.createOne(Business);

exports.getAllBusinesses = (req, res, next) => {
  const filter = {};

  if (req.user && req.user.role === "customer") {
    filter.isActive = true;
  }
  return factory.getAll(Business, filter)(req, res, next);
};

exports.getMyBusinesses = (req, res, next) => {
  const filter = {};

  if (req.user && req.user.role === "owner") {
    filter.owner = req.user._id;
  }
  return factory.getAll(Business, filter)(req, res, next);
};

exports.getMyBusiness = factory.getOne(Business, async (business, user) => {
  return business.owner.toString() === user._id.toString();
});

exports.getBusiness = factory.getOne(Business);

exports.updateBusiness = factory.updateOne(Business, async (business, user) => {
  return business.owner.toString() === user._id.toString();
});

exports.activateBusiness = catchAsynch(async (req, res, next) => {
  const Docs = await Service.updateMany({ business: req.params.id }, { $set: { isActive: true } });

  if (!Docs) {
    return next(new AppError("No Services Found for this Business !", 404));
  }
  return factory.activate(Business)(req, res, next);
});

exports.deActivateBusiness = catchAsynch(async (req, res, next) => {
  const business = await Business.findById(req.params.id);

  if (!business) {
    return next(new AppError("No Business Found for that ID!", 404));
  }

  // Validate ownership before touching Services
  if (business.owner.toString() !== req.user._id.toString()) {
    return next(new AppError("You are not authorized to perform this action!", 403));
  }

  // Cancel all waiting waitlist entries so they are never re-checked
  await waitlistService.cancelWaitingEntries({
    business: business._id,
  });

  // Cancel all pending and confirmed bookings
  await bookingController.cancelBookings({
    business: business._id,
  });

  // Deactivate all Services
  await Service.updateMany({ business: business._id }, { $set: { isActive: false } });

  // Reuse factory to deactivate Business
  return factory.deActivate(Business)(req, res, next);
});
