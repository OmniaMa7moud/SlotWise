const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

// Validate YYYY-MM-DD and return a UTC Date
exports.parseDate = (dateString) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateString)) {
    return null;
  }

  const [year, month, day] = dateString.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));

  // Reject impossible dates, e.g. 2026-02-30
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }

  return date;
};

// Return Monday 00:00 UTC for the week containing the supplied date
exports.getMonday = (date) => {
  const monday = new Date(date);

  const day = monday.getUTCDay();
  const daysSinceMonday = (day + 6) % 7;

  monday.setUTCDate(monday.getUTCDate() - daysSinceMonday);
  monday.setUTCHours(0, 0, 0, 0);

  return monday;
};

exports.getDayName = (date) => {
  return DAY_NAMES[date.getUTCDay()];
};

// Convert HH:mm into minutes after midnight
exports.timeToMinutes = (time) => {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
};

// Convert minutes after midnight into HH:mm
exports.minutesToTime = (minutes) => {
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;

  return `${String(hours).padStart(2, "0")}:${String(remainingMinutes).padStart(2, "0")}`;
};

// Check whether two appointment intervals overlap
exports.hasOverlap = (start, end, existingBookings) => {
  return existingBookings.some((booking) => {
    const existingStart = new Date(booking.startTime).getTime();

    const existingEnd = existingStart + booking.duration * 60 * 1000;

    return start < existingEnd && end > existingStart;
  });
};
