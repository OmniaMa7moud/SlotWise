const catchAsynch = require("../utils/catchAsynch");
const AppError = require("../utils/appError");

const factory = require("../controllers/handlerFactory");

const Booking = require("../models/bookingModel");
const Business = require("../models/businessModel");
const Service = require("../models/serviceModel");

const bookingService = require("../src/services/bookingService");

const {
  parseDate,
  getMonday,
  getDayName,
  timeToMinutes,
  minutesToTime,
  hasOverlap,
} = require("../utils/availability");

const { enqueueWaitlistProcessing } = require("../src/queues/bookingJobs");
const { enqueueBookingConfirmationEmail } = require("../src/queues/emailJobs");

// --------------------------------------------------
// Create booking
// --------------------------------------------------

exports.createBooking = catchAsynch(async (req, res) => {
  const booking = await bookingService.createBooking({
    customerId: req.user._id,
    serviceId: req.body.service,
    startTime: req.body.date,
    user: req.user,
  });

  res.status(201).json({
    status: "success",
    data: { booking },
  });
});

// --------------------------------------------------
// Get all bookings
// --------------------------------------------------

exports.getAllBookings = catchAsynch(async (req, res, next) => {
  const filter = {};

  if (req.user.role === "customer") {
    filter.customer = req.user._id;
  }

  return factory.getAll(Booking, filter)(req, res, next);
});

// --------------------------------------------------
// Get owner's bookings
// --------------------------------------------------

exports.getMyAllBookings = catchAsynch(async (req, res, next) => {
  if (req.user.role !== "owner") {
    return next(new AppError("You are not authorized to access bookings!", 403));
  }

  const businesses = await Business.find({
    owner: req.user._id,
  }).select("_id");

  const businessIds = businesses.map((business) => business._id);

  const filter = {
    business: { $in: businessIds },
  };

  return factory.getAll(Booking, filter)(req, res, next);
});

// --------------------------------------------------
// Get one booking
// --------------------------------------------------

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

// --------------------------------------------------
// Update booking
// --------------------------------------------------

exports.updateBooking = factory.updateOne(Booking, async (booking, user) => {
  const business = await Business.findOne({
    _id: booking.business,
    owner: user._id,
  });

  return !!business;
});

// --------------------------------------------------
// Bulk cancellation helper
// Database operation only. Does NOT enqueue jobs.
// --------------------------------------------------

exports.cancelBookings = bookingService.cancelBookings;

// --------------------------------------------------
// Cancel booking
// --------------------------------------------------

exports.cancelBooking = catchAsynch(async (req, res) => {
  const booking = await bookingService.cancelBooking({
    bookingId: req.params.id,
    userId: req.user._id,
    userRole: req.user.role,
  });

  // A normal cancellation may release a slot.
  await enqueueWaitlistProcessing(booking);

  res.status(200).json({
    status: "success",
    message: "Booking cancelled successfully",
    data: { booking },
  });
});

// --------------------------------------------------
// Confirm booking
// --------------------------------------------------

exports.confirmBooking = catchAsynch(async (req, res) => {
  const booking = await bookingService.confirmBooking({
    bookingId: req.params.id,
    ownerId: req.user._id,
  });

  await enqueueBookingConfirmationEmail(booking);

  res.status(200).json({
    status: "success",
    data: { booking },
  });
});

// --------------------------------------------------
// Reject booking
// --------------------------------------------------

exports.rejectBooking = catchAsynch(async (req, res) => {
  const booking = await bookingService.rejectBooking({
    bookingId: req.params.id,
    ownerId: req.user._id,
  });

  // Rejection releases the slot.
  await enqueueWaitlistProcessing(booking);

  res.status(200).json({
    status: "success",
    data: { booking },
  });
});

// --------------------------------------------------
// Complete booking
// --------------------------------------------------

exports.completeBooking = catchAsynch(async (req, res) => {
  const booking = await bookingService.completeBooking({
    bookingId: req.params.id,
    ownerId: req.user._id,
  });

  res.status(200).json({
    status: "success",
    data: { booking },
  });
});

// --------------------------------------------------
// Get service availability
// --------------------------------------------------

exports.getServiceAvailability = catchAsynch(async (req, res, next) => {
  const requestedDate = parseDate(req.query.week);

  if (!requestedDate) {
    return next(new AppError("Please provide a valid week date using YYYY-MM-DD.", 400));
  }

  const weekStart = getMonday(requestedDate);

  const weekEnd = new Date(weekStart);
  weekEnd.setUTCDate(weekEnd.getUTCDate() + 7);

  const service = await Service.findById(req.params.serviceId).select(
    "name business duration isActive",
  );

  if (!service) {
    return next(new AppError("No Service Found!", 404));
  }

  if (!service.isActive) {
    return next(new AppError("This Service is inactive!", 400));
  }

  const business = await Business.findById(service.business).select("name workingHours isActive");

  if (!business) {
    return next(new AppError("No Business Found for this Service!", 404));
  }

  if (!business.isActive) {
    return next(new AppError("This Business is inactive!", 400));
  }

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

  const availability = [];
  const now = new Date();

  for (let i = 0; i < 7; i++) {
    const currentDate = new Date(weekStart);
    currentDate.setUTCDate(weekStart.getUTCDate() + i);

    const dateString = currentDate.toISOString().slice(0, 10);
    const dayName = getDayName(currentDate);

    const workingDay = business.workingHours.find((day) => day.day === dayName);

    const dayAvailability = {
      date: dateString,
      slots: [],
    };

    if (!workingDay || workingDay.isClosed) {
      availability.push(dayAvailability);
      continue;
    }

    const openingMinutes = timeToMinutes(workingDay.open);
    const closingMinutes = timeToMinutes(workingDay.close);

    for (
      let startMinutes = openingMinutes;
      startMinutes + service.duration <= closingMinutes;
      startMinutes += 30
    ) {
      const startTime = new Date(currentDate);

      startTime.setUTCHours(Math.floor(startMinutes / 60), startMinutes % 60, 0, 0);

      const endTime = new Date(startTime.getTime() + service.duration * 60 * 1000);

      if (startTime < now) continue;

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
