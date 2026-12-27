const catchAsynch = require("../utils/catchAsynch");
const AppError = require("../utils/appError");
const factory = require("./handlerFactory");
const Booking = require("../models/bookingModel");
const Service = require("../models/serviceModel");
const Business = require("../models/businessModel");
const {
  parseDate,
  getMonday,
  getDayName,
  timeToMinutes,
  minutesToTime,
  hasOverlap,
} = require("../utils/availability");

const validateWorkingHours = (date, duration, workingHours) => {
  const bookingDate = new Date(date);

  if (Number.isNaN(bookingDate.getTime())) {
    throw new AppError("Invalid booking start time.", 400);
  }
  const bookingStartTime = bookingDate.toISOString().slice(11, 16);
  const bookingEnd = new Date(bookingDate.getTime() + duration * 60 * 1000);
  const bookingEndTime = bookingEnd.toISOString().slice(11, 16);
  const bookingDay = bookingDate.toLocaleDateString("en-US", {
    weekday: "long",
    timeZone: "UTC",
  });

  if (bookingEnd.toISOString().slice(0, 10) !== bookingDate.toISOString().slice(0, 10)) {
    throw new AppError("Booking cannot extend beyond the business day.", 400);
  }
  const workingDay = workingHours.find((item) => item.day === bookingDay);

  if (!workingDay || workingDay.isClosed) {
    throw new AppError("Business is closed on this day.", 400);
  }
  if (bookingStartTime < workingDay.open || bookingEndTime > workingDay.close) {
    throw new AppError("Booking must be within business working hours.", 400);
  }

  return { bookingDate, bookingEnd };
};

const checkBookingsOverlapping = async (businessId, bookingDate, bookingEnd) => {
  const existingBookings = await Booking.find({
    business: businessId,
    status: { $in: ["pending", "confirmed"] },
    startTime: { $lt: bookingEnd },
  });

  const overlappingBooking = existingBookings.find((booking) => {
    const existingEndTime = new Date(booking.startTime.getTime() + booking.duration * 60 * 1000);

    return existingEndTime > bookingDate;
  });

  if (overlappingBooking) {
    throw new AppError("This time slot is already booked. Please choose another time.", 409);
  }
};

const prepareBookingData = async (req, res, next) => {
  const { service, date } = req.body;

  if (!service || !date) {
    return next(new AppError("Please Provide service ID and Date !", 400));
  }

  // Check Service and buisness activations
  const serviceRetrieved = await Service.findById(req.body.service).populate(
    "business",
    "name workingHours isActive owner",
  );
  // Validate service and business exists
  if (!serviceRetrieved || !serviceRetrieved.business) {
    return next(new AppError("Please check service or business exists !", 404));
  }
  // Owners can only create bookings for their own businesses
  if (req.user.role === "owner" && !serviceRetrieved.business.owner.equals(req.user._id)) {
    throw new AppError("You are not authorized to create bookings for this business.", 403);
  }
  // Both Business and Service have to be activated
  if (!serviceRetrieved.isActive || !serviceRetrieved.business.isActive) {
    return next(new AppError("Business or Service is Deactivated !", 403));
  }

  // Validate Working Hours
  const { bookingDate, bookingEnd } = validateWorkingHours(
    req.body.date,
    serviceRetrieved.duration,
    serviceRetrieved.business.workingHours,
  );

  // Check Other Bookings Overlapping
  await checkBookingsOverlapping(serviceRetrieved.business._id, bookingDate, bookingEnd);

  // Return booking data
  return {
    customer: req.user._id,
    business: serviceRetrieved.business._id,
    businessName: serviceRetrieved.business.name,
    service: serviceRetrieved._id,
    serviceName: serviceRetrieved.name,
    startTime: bookingDate,
    endTime: bookingEnd,
    duration: serviceRetrieved.duration,
    price: serviceRetrieved.price,
  };
};

exports.createBooking = factory.createOne(Booking, prepareBookingData);

exports.getAllBookings = catchAsynch(async (req, res, next) => {
  let filter = {};

  // Customer: retrieve only their own bookings.
  if (req.user.role === "customer") {
    filter.customer = req.user._id;
  }

  return factory.getAll(Booking, filter)(req, res, next);
});

exports.getMyAllBookings = catchAsynch(async (req, res, next) => {
  let filter = {};

  // Owner: retrieve bookings belonging to their businesses.
  if (req.user.role === "owner") {
    const businesses = await Business.find({
      owner: req.user._id,
    }).select("_id");

    const businessIds = businesses.map((business) => business._id);

    filter.business = { $in: businessIds };
  } else {
    return next(new AppError("You are not authorized to access bookings!", 403));
  }
  return factory.getAll(Booking, filter)(req, res, next);
});

exports.getBooking = factory.getOne(Booking, async (booking, user) => {
  return booking.customer.toString() === user._id.toString();
});

exports.getMyBooking = factory.getOne(Booking, async (booking, user) => {
  const business = await Business.findOne({
    _id: booking.business,
    owner: user._id,
  });

  return !!business;
});

exports.updateBooking = factory.updateOne(Booking, async (booking, user) => {
  const business = await Business.findOne({
    _id: booking.business,
    owner: user._id,
  });

  return !!business;
});

// General Cancellation Method
exports.cancelBookings = async (filter) => {
  return await Booking.updateMany(
    {
      ...filter,
      status: { $in: ["pending", "confirmed"] },
    },
    {
      $set: { status: "cancelled" },
    },
  );
};

exports.cancelBooking = catchAsynch(async (req, res, next) => {
  const booking = await Booking.findById(req.params.id);

  if (!booking) {
    return next(new AppError("No Booking Found for that ID!", 404));
  }

  let isAuthorized = false;

  if (req.user.role === "customer") {
    isAuthorized = booking.customer.toString() === req.user._id.toString();
  }

  if (req.user.role === "owner") {
    const business = await Business.findOne({
      _id: booking.business,
      owner: req.user._id,
    });

    isAuthorized = !!business;
  }

  if (!isAuthorized) {
    return next(new AppError("You are not authorized to cancel this booking!", 403));
  }

  if (!["pending", "confirmed"].includes(booking.status)) {
    return next(new AppError("This booking cannot be cancelled!", 400));
  }

  await exports.cancelBookings({ _id: booking._id });

  res.status(200).json({
    status: "success",
    message: "Booking cancelled successfully",
  });
});

exports.confirmBooking = catchAsynch(async (req, res, next) => {
  const booking = await Booking.findById(req.params.id);

  if (!booking) {
    return next(new AppError("No Booking Found!", 404));
  }

  // Verify that the booking belongs to a business owned by this user
  const business = await Business.findOne({
    _id: booking.business,
    owner: req.user._id,
  });

  if (!business) {
    return next(new AppError("You are not authorized to confirm this booking!", 403));
  }

  if (booking.status !== "pending") {
    return next(new AppError("Only pending bookings can be confirmed!", 409));
  }

  const updatedBooking = await Booking.findOneAndUpdate(
    { _id: booking._id, status: "pending" },
    { $set: { status: "confirmed" } },
    { new: true, runValidators: true },
  );

  if (!updatedBooking) {
    return next(new AppError("Booking status has changed. Please try again!", 409));
  }

  res.status(200).json({
    status: "success",
    data: { booking: updatedBooking },
  });
});

exports.rejectBooking = catchAsynch(async (req, res, next) => {
  const booking = await Booking.findById(req.params.id);

  if (!booking) {
    return next(new AppError("No Booking Found!", 404));
  }

  // Verify business ownership
  const business = await Business.findOne({
    _id: booking.business,
    owner: req.user._id,
  });

  if (!business) {
    return next(new AppError("You are not authorized to reject this booking!", 403));
  }

  // Only pending bookings can be rejected
  if (booking.status !== "pending") {
    return next(new AppError("Only pending bookings can be rejected!", 409));
  }

  const updatedBooking = await Booking.findOneAndUpdate(
    { _id: booking._id, status: "pending" },
    { $set: { status: "cancelled" } },
    { new: true, runValidators: true },
  );

  if (!updatedBooking) {
    return next(new AppError("Booking status has changed. Please try again!", 409));
  }

  res.status(200).json({
    status: "success",
    data: { booking: updatedBooking },
  });
});

exports.completeBooking = catchAsynch(async (req, res, next) => {
  const booking = await Booking.findById(req.params.id);

  if (!booking) {
    return next(new AppError("No Booking Found!", 404));
  }

  const business = await Business.findOne({
    _id: booking.business,
    owner: req.user._id,
  });

  if (!business) {
    return next(new AppError("You are not authorized to complete this booking!", 403));
  }

  if (booking.status !== "confirmed") {
    return next(new AppError("Only confirmed bookings can be completed!", 409));
  }

  if (booking.endTime > new Date()) {
    return next(new AppError("You cannot complete a booking before its scheduled end time!", 400));
  }

  const updatedBooking = await Booking.findOneAndUpdate(
    { _id: booking._id, status: "confirmed" },
    { $set: { status: "completed" } },
    { new: true, runValidators: true },
  );

  if (!updatedBooking) {
    return next(new AppError("Booking status has changed. Please try again!", 409));
  }

  res.status(200).json({
    status: "success",
    data: { booking: updatedBooking },
  });
});

exports.getServiceAvailability = catchAsynch(async (req, res, next) => {
  // 1. Validate the requested week
  const requestedDate = parseDate(req.query.week);

  if (!requestedDate) {
    return next(new AppError("Please provide a valid week date using YYYY-MM-DD.", 400));
  }

  // 2. Calculate Monday 00:00 UTC and the following Monday
  const weekStart = getMonday(requestedDate);

  const weekEnd = new Date(weekStart);
  weekEnd.setUTCDate(weekEnd.getUTCDate() + 7);

  // 3. Find the Service
  const service = await Service.findById(req.params.serviceId).select(
    "name business duration isActive",
  );

  if (!service) {
    return next(new AppError("No Service Found!", 404));
  }

  if (!service.isActive) {
    return next(new AppError("This Service is inactive!", 400));
  }

  // 4. Find the associated Business
  const business = await Business.findById(service.business).select("name workingHours isActive");

  if (!business) {
    return next(new AppError("No Business Found for this Service!", 404));
  }

  if (!business.isActive) {
    return next(new AppError("This Business is inactive!", 400));
  }

  // 5. Retrieve bookings that can block availability.
  // Include bookings starting before the week if their duration
  // means they may overlap the beginning of the requested week.
  const existingBookings = await Booking.find({
    business: business._id,
    status: { $in: ["pending", "confirmed"] },
    startTime: { $lt: weekEnd },
    $expr: {
      $gt: [
        {
          $add: ["$startTime", { $multiply: ["$duration", 60000] }],
        },
        weekStart,
      ],
    },
  }).select("startTime duration");

  // 6. Generate availability for all seven days
  const availability = [];
  const now = new Date();

  for (let i = 0; i < 7; i++) {
    const currentDate = new Date(weekStart);
    currentDate.setUTCDate(weekStart.getUTCDate() + i);

    const dateString = currentDate.toISOString().slice(0, 10);
    const dayName = getDayName(currentDate);

    const workingDay = business.workingHours.find((day) => day.day === dayName);

    // Default to no slots
    const dayAvailability = {
      date: dateString,
      slots: [],
    };

    // Closed or missing working day
    if (!workingDay || workingDay.isClosed) {
      availability.push(dayAvailability);
      continue;
    }

    const openingMinutes = timeToMinutes(workingDay.open);
    const closingMinutes = timeToMinutes(workingDay.close);

    // Generate candidate slots every 30 minutes
    for (
      let startMinutes = openingMinutes;
      startMinutes + service.duration <= closingMinutes;
      startMinutes += 30
    ) {
      const startTime = new Date(currentDate);

      startTime.setUTCHours(Math.floor(startMinutes / 60), startMinutes % 60, 0, 0);

      const endTime = new Date(startTime.getTime() + service.duration * 60 * 1000);

      // Exclude past appointment start times
      if (startTime < now) {
        continue;
      }

      // Exclude overlapping bookings
      if (hasOverlap(startTime.getTime(), endTime.getTime(), existingBookings)) {
        continue;
      }

      dayAvailability.slots.push({
        time: minutesToTime(startMinutes),
        startTime: startTime.toISOString(),
      });
    }

    availability.push(dayAvailability);
  }

  // 7. Send response
  res.status(200).json({
    status: "success",
    results: availability.length,
    data: {
      service: {
        id: service._id,
        name: service.name,
        duration: service.duration,
      },
      business: {
        id: business._id,
        name: business.name,
      },
      week: {
        start: weekStart.toISOString().slice(0, 10),
        end: new Date(weekEnd.getTime() - 86400000).toISOString().slice(0, 10),
      },
      timezone: "UTC",
      availability,
    },
  });
});
