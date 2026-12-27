# SlotWise — Business Rules

All times are handled in **UTC**. Working hours, availability, and booking times are all compared in UTC.

## 1. Booking Rules

- A booking belongs to one customer, one business, and one service.
- The client sends only the service ID and the start time (`date`). The server finds the business, price, and duration from the service.
- The server calculates the end time (`startTime + duration`).
- The start time must be in the future.
- A booking must start and end on the same UTC day.
- A booking must fit inside the business's working hours for that weekday. A closed day cannot be booked.
- A business cannot have overlapping `pending` or `confirmed` bookings. Two bookings can be adjacent if one ends exactly when the other starts.
- Booking details preserve the business name, service name, duration, and price at the time of booking.
- Both the business and the service must be active.
- An owner can only create bookings inside their own business. A customer can book any active business.
- New bookings are always created as `pending`.

## 2. Booking Statuses

- `pending` — Awaiting owner confirmation. Blocks its time slot.
- `confirmed` — Approved by the owner. Blocks its time slot.
- `cancelled` — Cancelled by the customer or owner, or rejected by the owner. Does not block the slot.
- `completed` — Appointment finished.

**Allowed transitions**

| From                    | To          | Who                                         | Notes                                   |
| ----------------------- | ----------- | ------------------------------------------- | --------------------------------------- |
| `pending`               | `confirmed` | Business owner                              | Queues a confirmation email             |
| `pending`               | `cancelled` | Business owner (**reject**)                 | Releases the slot to the waitlist       |
| `pending`, `confirmed`  | `cancelled` | Customer who booked, or the business owner  | Releases the slot to the waitlist       |
| `confirmed`             | `completed` | Business owner                              | Only after the booking's end time       |

Any other transition is rejected (`409`, or `400` for cancellation and early completion). Status changes use an atomic conditional update, so two simultaneous changes cannot both succeed.

## 3. Cancellation Rules

- A customer can cancel only their own `pending` or `confirmed` bookings, at any time. There is no cancellation deadline yet.
- An owner can cancel bookings of their own businesses.
- Admins cannot cancel bookings.
- Cancelled bookings no longer block availability.
- Cancellation does not delete the booking record.
- A cancellation or rejection queues a background job that offers the released slot to the waitlist (see Waitlist Rules).

## 4. Availability Rules

- `GET /bookings/availability/{serviceId}?week=YYYY-MM-DD` is public.
- It returns the Monday-to-Sunday week (UTC) that contains the given date.
- Slots start every 30 minutes, from opening time until the service can still finish before closing time.
- Slots in the past, and slots that overlap a `pending` or `confirmed` booking, are not returned.
- Closed days return an empty slot list.
- Inactive services or businesses cannot be queried (`400`).
- Availability may change before a booking is created, so the server validates again when booking.

## 5. Waitlist Rules

- A customer requests **one exact slot**: a service and a `requestedStartTime`. It uses the same future-time and working-hours checks as a booking.
- **Slot is free:** a `pending` booking is created immediately and the entry is stored as `booked`. A confirmation email is queued.
- **Slot is taken:** the entry is stored as `waiting`. It does not reserve the slot.
- A customer cannot have two active (`waiting` or `booked`) entries for the same service and exact time.
- When a booking is cancelled or rejected, a background job (`process-waitlist`) checks the `waiting` entries for that business and exact start time, oldest first.
  - The first entry whose booking succeeds becomes `booked` and gets a `pending` booking and a confirmation email.
  - If the slot is occupied again (`409`), the entry keeps waiting.
  - If the service or business is no longer available (`403`/`404`), the entry becomes `cancelled`.
- A customer can cancel their own entry. If it was already `booked`, its linked pending booking is cancelled too.
- Owners can list the `waiting` entries of their businesses. Booking from the waitlist is automatic, so owners do not contact customers manually.

## 6. Service Rules

- Each service has a duration (at least 30 minutes, a multiple of 30) and a price (at least 10 EGP).
- A service name must be unique inside its business.
- A service can only be created for an active business owned by the current owner.
- Inactive services cannot be booked.
- Services referenced by historical bookings are deactivated rather than deleted. There is no delete endpoint.
- **Deactivating a service** cancels its `waiting` waitlist entries and its `pending`/`confirmed` bookings, then sets `isActive` to `false`.

## 7. Business Profile Rules

- A business has exactly one owner and an owner can have several businesses.
- A business needs a unique name and email, an address, and working hours for all 7 weekdays. A phone number is optional but must be unique when given.
- **Deactivating a business** cancels its `waiting` waitlist entries and `pending`/`confirmed` bookings, deactivates all its services, then sets `isActive` to `false`.
- **Activating a business** also activates all its services.
- Customers only see active businesses and services in list endpoints.

## 8. Authentication Rules

- Anyone can sign up. Signup always creates a `customer`; `owner` and `admin` roles are assigned directly in the database.
- Login and signup return a JWT (also set as an httpOnly `jwt` cookie). Protected endpoints read it from the `Authorization: Bearer <token>` header.
- A token stops working when the user logs out (`tokenVersion` is incremented), changes their password after it was issued, or is deleted.
- Password reset tokens are sent by email and are valid for 10 minutes. Only a SHA-256 hash is stored.
- Updating or resetting a password returns a new token.

## 9. Background Jobs

Slow work runs outside the request, in BullMQ queues backed by Redis.

| Queue          | Job                    | Triggered by                                              | Retries                        |
| -------------- | ---------------------- | --------------------------------------------------------- | ------------------------------ |
| `bookingQueue` | `process-waitlist`     | Booking cancelled or rejected                             | 3 attempts, exponential 1 s    |
| `emailQueue`   | `booking-confirmation` | Booking confirmed, or a booking created from the waitlist | 5 attempts, exponential 2 s    |

- Job IDs are deterministic, so the same slot or booking status is not queued twice at the same time.
- The booking worker processes one job at a time (`concurrency: 1`) so two waitlist entries cannot take the same slot.
- Workers run as separate processes: `npm run worker:booking` and `npm run worker:email` (or `npm run start:all`).

## 10. Access Rules

- Customers can manage only their own bookings and waitlist entries.
- Owners can manage only their own businesses, services, and the bookings of their businesses.
- Admins have read access to the platform-wide lists.
- Permissions are enforced by the backend, not trusted from client input. See `permissions.md`.
