const Service = require("../models/serviceModel");
const factory = require("../controllers/handlerFactory");
const Business = require("../models/businessModel");
const AppError = require("../utils/appError");
const catchAsynch = require("../utils/catchAsynch");
const bookingController = require("./bookingController");
const waitlistService = require("../src/services/waitlistService");

exports.checkBusinessId = catchAsynch(async (req, res, next) => {
  let currentBusiness = {};

  const businesses = await Business.find({
    owner: req.user._id,
  }).select("_id isActive");

  if (!businesses) {
    return next(new AppError("No Businesses for this Owner !", 404));
  }

  const businessExists = businesses.some((business) => {
    if (business._id.toString() === req.body.business) {
      currentBusiness = business.isActive;
      return true;
    }

    return false;
  });

  if (!businessExists) {
    return next(new AppError("You don't own this business.", 403));
  }

  if (!currentBusiness) {
    return next(new AppError("You can't create a Service for Deactivated Business.", 403));
  }
  next();
});

exports.createService = catchAsynch(async (req, res, next) => {
  const business = await Business.findOne({
    _id: req.body.business,
    owner: req.user._id,
    isActive: true,
  });

  if (!business) {
    return next(new AppError("Business not found, inactive, or you are not authorized!", 403));
  }

  return factory.createOne(Service)(req, res, next);
});

exports.getAllServices = (req, res, next) => {
  const filter = {};

  if (req.user && req.user.role === "customer") {
    filter.isActive = true;
  }
  return factory.getAll(Service, filter)(req, res, next);
};

exports.getMyServices = (req, res, next) => {
  const filter = {};

  if (req.user && req.user.role === "owner") {
    filter.owner = req.user._id;
  }
  return factory.getAll(Service, filter)(req, res, next);
};

exports.getMyService = factory.getOne(Service, async (service, user) => {
  const business = await Business.findOne({
    _id: service.business,
    owner: user._id,
  });

  return !!business;
});

exports.getService = factory.getOne(Service);

exports.updateService = factory.updateOne(Service, async (service, user) => {
  const business = await Business.findOne({
    _id: service.business,
    owner: user._id,
  });

  return !!business;
});

exports.activateService = factory.activate(Service, async (service, user) => {
  const business = await Business.findOne({
    _id: service.business,
    owner: user._id,
  });

  return !!business;
});

exports.deActivateService = catchAsynch(async (req, res, next) => {
  const service = await Service.findById(req.params.id);

  if (!service) {
    return next(new AppError("No Service Found for that ID!", 404));
  }

  const business = await Business.findOne({
    _id: service.business,
    owner: req.user._id,
  });

  if (!business) {
    return next(new AppError("You are not authorized to perform this action!", 403));
  }

  // Cancel waiting waitlist entries for this Service so they are never re-checked
  await waitlistService.cancelWaitingEntries({
    service: service._id,
  });

  // Cancell Service Bookings First
  await bookingController.cancelBookings({
    service: service._id,
  });

  // Deactivate Service
  return factory.deActivate(Service, async (service, user) => {
    const business = await Business.findOne({
      _id: service.business,
      owner: user._id,
    });

    return !!business;
  })(req, res, next);
});
