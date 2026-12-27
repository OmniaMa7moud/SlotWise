const mongoose = require("mongoose");

const AppError = require("../../utils/appError");
const Service = require("../../models/serviceModel");

const Waitlist = require("../../models/waitlistModel");
const bookingService = require("./bookingService");
const { enqueueBookingConfirmationEmail } = require("../queues/emailJobs");

// --------------------------------------------------
// Join waitlist
// --------------------------------------------------

exports.joinWaitlist = async ({ customerId, serviceId, requestedStartTime }) => {
  const session = await mongoose.startSession();

  let result;

  try {
    await session.withTransaction(async () => {
      if (!mongoose.isValidObjectId(customerId) || !mongoose.isValidObjectId(serviceId)) {
        throw new AppError("Invalid customer or service ID.", 400);
      }

      const startTime = new Date(requestedStartTime);

      if (Number.isNaN(startTime.getTime())) {
        throw new AppError("Invalid requested start time.", 400);
      }

      // Validate the service/business and requested working hours
      // through the shared booking service.
      //
      // We intentionally do not create a booking here yet because
      // the slot may already be occupied.
      const context = await bookingService
        .getBookingContext(serviceId, startTime, null, session)
        .catch((err) => {
          // A 409 means the slot is occupied, which is allowed
          // when joining the waitlist.
          if (err.statusCode === 409) return null;
          throw err;
        });

      let service;
      let business;

      if (context) {
        service = context.service;
        business = context.business;
      } else {
        service = await Service.findById(serviceId)
          .populate("business", "isActive name")
          .session(session);

        if (!service || !service.business) {
          throw new AppError("Service or Business not found.", 404);
        }

        if (!service.isActive || !service.business.isActive) {
          throw new AppError("Business or Service is deactivated.", 403);
        }

        business = service.business;
      }

      const [entry] = await Waitlist.create(
        [
          {
            customer: customerId,
            business: business._id,
            service: service._id,
            requestedStartTime: startTime,
            status: "waiting",
          },
        ],
        { session },
      );

      let booking;

      if (context) {
        // The slot was free when we checked it.
        // Reuse the shared booking creation rules.
        booking = await bookingService.createBooking({
          customerId,
          serviceId,
          startTime,
          session,
        });

        entry.status = "booked";
        entry.booking = booking._id;

        await entry.save({ session });
      }

      result = {
        waitlistEntry: entry,
        booking: booking || null,
        immediatelyBooked: !!booking,
      };
    });

    // The slot was free and a booking was created immediately.
    // Notify the customer once the transaction has committed.
    if (result.booking) {
      await enqueueBookingConfirmationEmail(result.booking);
    }

    return result;
  } finally {
    await session.endSession();
  }
};

// --------------------------------------------------
// Process waiting entries for an available slot
// --------------------------------------------------

exports.processWaitlistSlot = async ({ businessId, requestedStartTime }) => {
  if (!mongoose.isValidObjectId(businessId)) {
    throw new AppError("Invalid business ID in queue job.", 400);
  }

  const startTime = new Date(requestedStartTime);

  if (Number.isNaN(startTime.getTime())) {
    throw new AppError("Invalid requested start time in queue job.", 400);
  }

  const waitingEntries = await Waitlist.find({
    business: businessId,
    requestedStartTime: startTime,
    status: "waiting",
  }).sort({ createdAt: 1, _id: 1 });

  for (const entry of waitingEntries) {
    const session = await mongoose.startSession();

    let createdBooking = null;

    try {
      await session.withTransaction(async () => {
        // Re-read the entry inside the transaction.
        const currentEntry = await Waitlist.findOne({
          _id: entry._id,
          status: "waiting",
        }).session(session);

        if (!currentEntry) return;

        try {
          createdBooking = await bookingService.createBooking({
            customerId: currentEntry.customer,
            serviceId: currentEntry.service,
            startTime: currentEntry.requestedStartTime,
            session,
          });
        } catch (err) {
          if (err.statusCode === 409) {
            // The slot is occupied again.
            // Keep this entry waiting.
            createdBooking = null;
            return;
          }

          if (err.statusCode === 403 || err.statusCode === 404) {
            // Business or Service is no longer eligible.
            currentEntry.status = "cancelled";
            await currentEntry.save({ session });
            return;
          }

          throw err;
        }

        currentEntry.status = "booked";
        currentEntry.booking = createdBooking._id;

        await currentEntry.save({ session });
      });

      if (createdBooking) {
        // Notify the customer once the transaction has committed.
        await enqueueBookingConfirmationEmail(createdBooking);

        return {
          status: "booked",
          waitlistId: entry._id,
          bookingId: createdBooking._id,
        };
      }
    } finally {
      await session.endSession();
    }
  }

  return {
    status: "no-booking-created",
    checkedEntries: waitingEntries.length,
  };
};

// --------------------------------------------------
// Bulk cancellation of waiting entries
// Used when a service or business is deactivated.
// Database operation only. Does NOT enqueue jobs.
// --------------------------------------------------

exports.cancelWaitingEntries = async (filter, session) => {
  let query = Waitlist.updateMany(
    {
      ...filter,
      status: "waiting",
    },
    {
      $set: { status: "cancelled" },
    },
  );

  if (session) query = query.session(session);

  return query;
};

// --------------------------------------------------
// Cancel waitlist entry
// --------------------------------------------------

exports.cancelWaitlistEntry = async ({ waitlistId, customerId }) => {
  const session = await mongoose.startSession();

  let result;

  try {
    await session.withTransaction(async () => {
      const entry = await Waitlist.findOne({
        _id: waitlistId,
        customer: customerId,
      }).session(session);

      if (!entry) {
        throw new AppError("Waitlist entry not found.", 404);
      }

      if (entry.status === "cancelled") {
        throw new AppError("This waitlist entry is already cancelled.", 400);
      }

      let cancelledBooking = null;

      if (entry.status === "booked" && entry.booking) {
        // Cancel the pending booking linked to this entry.
        // The booking service checks customer ownership and status.
        cancelledBooking = await bookingService.cancelBooking({
          bookingId: entry.booking,
          userId: customerId,
          userRole: "customer",
          session,
        });
      }

      entry.status = "cancelled";
      await entry.save({ session });

      result = {
        waitlistEntry: entry,
        cancelledBooking,
      };
    });

    return result;
  } finally {
    await session.endSession();
  }
};
