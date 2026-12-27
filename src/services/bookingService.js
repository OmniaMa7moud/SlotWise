const mongoose = require("mongoose");

const AppError = require("../../utils/appError");
const Booking = require("../../models/bookingModel");
const Business = require("../../models/businessModel");
const Service = require("../../models/serviceModel");

// --------------------------------------------------
// Helpers
// --------------------------------------------------

const validateWorkingHours = (startTime, duration, workingHours) => {
  const bookingDate = new Date(startTime);

  if (Number.isNaN(bookingDate.getTime())) {
    throw new AppError("Invalid booking start time.", 400);
  }

  if (bookingDate <= new Date()) {
    throw new AppError("Booking start time must be in the future.", 400);
  }

  const bookingEnd = new Date(bookingDate.getTime() + duration * 60 * 1000);

  const startDateString = bookingDate.toISOString().slice(0, 10);
  const endDateString = bookingEnd.toISOString().slice(0, 10);

  if (startDateString !== endDateString) {
    throw new AppError("Booking cannot extend beyond the business day.", 400);
  }

  const bookingDay = bookingDate.toLocaleDateString("en-US", {
    weekday: "long",
    timeZone: "UTC",
  });

  const workingDay = workingHours.find((item) => item.day === bookingDay);

  if (!workingDay || workingDay.isClosed) {
    throw new AppError("Business is closed on this day.", 400);
  }

  const bookingStartTime = bookingDate.toISOString().slice(11, 16);
  const bookingEndTime = bookingEnd.toISOString().slice(11, 16);

  if (bookingStartTime < workingDay.open || bookingEndTime > workingDay.close) {
    throw new AppError("Booking must be within business working hours.", 400);
  }

  return { bookingDate, bookingEnd };
};

const checkBookingsOverlapping = async (businessId, bookingDate, bookingEnd, session) => {
  let query = Booking.findOne({
    business: businessId,
    status: { $in: ["pending", "confirmed"] },
    startTime: { $lt: bookingEnd },
    $expr: {
      $gt: [
        {
          $add: ["$startTime", { $multiply: ["$duration", 60000] }],
        },
        bookingDate,
      ],
    },
  });

  if (session) query = query.session(session);

  const overlappingBooking = await query;

  if (overlappingBooking) {
    throw new AppError("This time slot is already booked. Please choose another time.", 409);
  }
};

const getBookingContext = async (serviceId, startTime, user, session) => {
  if (!serviceId || !startTime) {
    throw new AppError("Please provide a Service ID and booking start time.", 400);
  }

  if (!mongoose.isValidObjectId(serviceId)) {
    throw new AppError("Invalid Service ID.", 400);
  }

  let serviceQuery = Service.findById(serviceId).populate(
    "business",
    "name workingHours isActive owner",
  );

  if (session) serviceQuery = serviceQuery.session(session);

  const service = await serviceQuery;

  if (!service || !service.business) {
    throw new AppError("Service or associated Business not found.", 404);
  }

  const business = service.business;

  if (!service.isActive || !business.isActive) {
    throw new AppError("Business or Service is deactivated.", 403);
  }

  if (user?.role === "owner" && !business.owner.equals(user._id)) {
    throw new AppError("You are not authorized to create bookings for this business.", 403);
  }

  const { bookingDate, bookingEnd } = validateWorkingHours(
    startTime,
    service.duration,
    business.workingHours,
  );

  await checkBookingsOverlapping(business._id, bookingDate, bookingEnd, session);

  return {
    service,
    business,
    bookingDate,
    bookingEnd,
  };
};

// --------------------------------------------------
// Create booking
// --------------------------------------------------

exports.createBooking = async ({ customerId, serviceId, startTime, user, session }) => {
  if (!mongoose.isValidObjectId(customerId)) {
    throw new AppError("Invalid customer ID.", 400);
  }

  const { service, business, bookingDate, bookingEnd } = await getBookingContext(
    serviceId,
    startTime,
    user,
    session,
  );

  const bookingData = {
    customer: customerId,
    business: business._id,
    businessName: business.name,
    service: service._id,
    serviceName: service.name,
    startTime: bookingDate,
    duration: service.duration,
    price: service.price,
    status: "pending",
  };

  let booking;

  if (session) {
    [booking] = await Booking.create([bookingData], { session });
  } else {
    booking = await Booking.create(bookingData);
  }

  return booking;
};

// --------------------------------------------------
// Bulk cancellation (database operation only)
// --------------------------------------------------

exports.cancelBookings = async (filter, session) => {
  let query = Booking.updateMany(
    {
      ...filter,
      status: { $in: ["pending", "confirmed"] },
    },
    {
      $set: { status: "cancelled" },
    },
  );

  if (session) query = query.session(session);

  return query;
};

// --------------------------------------------------
// Cancel one booking
// --------------------------------------------------

exports.cancelBooking = async ({ bookingId, userId, userRole, session }) => {
  let query = Booking.findById(bookingId);

  if (session) query = query.session(session);

  const booking = await query;

  if (!booking) {
    throw new AppError("No Booking Found for that ID!", 404);
  }

  let isAuthorized = false;

  if (userRole === "customer") {
    isAuthorized = booking.customer.equals(userId);
  } else if (userRole === "owner") {
    let businessQuery = Business.findOne({
      _id: booking.business,
      owner: userId,
    });

    if (session) businessQuery = businessQuery.session(session);

    isAuthorized = !!(await businessQuery);
  }

  if (!isAuthorized) {
    throw new AppError("You are not authorized to cancel this booking!", 403);
  }

  if (!["pending", "confirmed"].includes(booking.status)) {
    throw new AppError("This booking cannot be cancelled!", 400);
  }

  const updatedBooking = await Booking.findOneAndUpdate(
    {
      _id: booking._id,
      status: { $in: ["pending", "confirmed"] },
    },
    { $set: { status: "cancelled" } },
    {
      new: true,
      runValidators: true,
      ...(session && { session }),
    },
  );

  if (!updatedBooking) {
    throw new AppError("Booking status has changed. Please try again!", 409);
  }

  return updatedBooking;
};

// --------------------------------------------------
// Confirm booking
// --------------------------------------------------

exports.confirmBooking = async ({ bookingId, ownerId, session }) => {
  const booking = await Booking.findById(bookingId).session(session || null);

  if (!booking) {
    throw new AppError("No Booking Found!", 404);
  }

  let businessQuery = Business.findOne({
    _id: booking.business,
    owner: ownerId,
  });

  if (session) businessQuery = businessQuery.session(session);

  const business = await businessQuery;

  if (!business) {
    throw new AppError("You are not authorized to confirm this booking!", 403);
  }

  if (booking.status !== "pending") {
    throw new AppError("Only pending bookings can be confirmed!", 409);
  }

  const updatedBooking = await Booking.findOneAndUpdate(
    { _id: booking._id, status: "pending" },
    { $set: { status: "confirmed" } },
    {
      new: true,
      runValidators: true,
      ...(session && { session }),
    },
  );

  if (!updatedBooking) {
    throw new AppError("Booking status has changed. Please try again!", 409);
  }

  return updatedBooking;
};

// --------------------------------------------------
// Reject booking
// --------------------------------------------------

exports.rejectBooking = async ({ bookingId, ownerId, session }) => {
  const booking = await Booking.findById(bookingId).session(session || null);

  if (!booking) {
    throw new AppError("No Booking Found!", 404);
  }

  let businessQuery = Business.findOne({
    _id: booking.business,
    owner: ownerId,
  });

  if (session) businessQuery = businessQuery.session(session);

  const business = await businessQuery;

  if (!business) {
    throw new AppError("You are not authorized to reject this booking!", 403);
  }

  if (booking.status !== "pending") {
    throw new AppError("Only pending bookings can be rejected!", 409);
  }

  const updatedBooking = await Booking.findOneAndUpdate(
    { _id: booking._id, status: "pending" },
    { $set: { status: "cancelled" } },
    {
      new: true,
      runValidators: true,
      ...(session && { session }),
    },
  );

  if (!updatedBooking) {
    throw new AppError("Booking status has changed. Please try again!", 409);
  }

  return updatedBooking;
};

// --------------------------------------------------
// Complete booking
// --------------------------------------------------

exports.completeBooking = async ({ bookingId, ownerId }) => {
  const booking = await Booking.findById(bookingId);

  if (!booking) {
    throw new AppError("No Booking Found!", 404);
  }

  const business = await Business.findOne({
    _id: booking.business,
    owner: ownerId,
  });

  if (!business) {
    throw new AppError("You are not authorized to complete this booking!", 403);
  }

  if (booking.status !== "confirmed") {
    throw new AppError("Only confirmed bookings can be completed!", 409);
  }

  if (booking.endTime > new Date()) {
    throw new AppError("You cannot complete a booking before its scheduled end time!", 400);
  }

  const updatedBooking = await Booking.findOneAndUpdate(
    { _id: booking._id, status: "confirmed" },
    { $set: { status: "completed" } },
    { new: true, runValidators: true },
  );

  if (!updatedBooking) {
    throw new AppError("Booking status has changed. Please try again!", 409);
  }

  return updatedBooking;
};

// --------------------------------------------------
// Shared booking validation for availability queries
// --------------------------------------------------

exports.validateWorkingHours = validateWorkingHours;
exports.checkBookingsOverlapping = checkBookingsOverlapping;
exports.getBookingContext = getBookingContext;
