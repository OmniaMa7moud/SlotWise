# SlotWise — Requirements

## 1. Overview

SlotWise is a REST API for appointment booking and waitlist management. It helps customers book services and allows business owners to manage their services and appointments.

## 2. User Roles

- **Customer:** Browse businesses and services, check availability, book appointments, manage their bookings, and join the waitlist.
- **Owner:** Manage businesses, services, appointments, and view waitlist entries.
- **Admin:** Read platform-wide lists and look up users. Further admin features are planned.

## 3. Core Features

Implemented:

- User signup, login, logout, password update, and password reset by email.
- Business profiles with address and weekly working hours (UTC), and activation/deactivation.
- Service management with configurable durations (multiples of 30 minutes) and prices.
- Weekly availability per service, and appointment booking with overlap prevention.
- Booking lifecycle: create, confirm, reject, cancel, and complete.
- Automatic waitlist: customers wait for a taken slot and are booked automatically when it is released.
- Background jobs for waitlist processing and booking confirmation emails.
- Interactive API documentation (Swagger UI) and a health check endpoint.

Planned (see `delayedTasks.md`):

- Admin management features and platform statistics.
- Business statistics.
- Holidays and unavailable periods.
- Cancellation restrictions and pending-booking expiry.
- Timezones other than UTC.

## 4. Technical Requirements

- **Backend:** Node.js and Express.js 5.
- **Database:** MongoDB with Mongoose.
- **Authentication:** JWT (`jsonwebtoken`) with bcrypt password hashing.
- **Background jobs:** BullMQ queues on Redis (`ioredis`), with separate worker processes.
- **Email:** Nodemailer.
- **API documentation:** OpenAPI 3 (`docs/openapi.yaml`) served with Swagger UI at `/api/v1/docs`.
- **Testing:** Jest and Supertest, plus manual testing with Insomnia.
- Secure authentication, role-based authorization, input validation, and consistent error handling.
- Reliable booking conflict prevention and data integrity.

## 5. Running the Project

| Command                 | Purpose                                                  |
| ----------------------- | -------------------------------------------------------- |
| `npm run dev`           | Start the API with nodemon                               |
| `npm start`             | Start the API                                            |
| `npm run worker:booking`| Start the waitlist worker                                |
| `npm run worker:email`  | Start the email worker                                   |
| `npm run start:all`     | Start the API and both workers together                  |
| `npm test`              | Run the Jest tests                                       |

Required environment variables include the MongoDB connection (`DATABASE`, `DATABASE_PASSWORD`), `PORT`, `NODE_ENV`, the JWT settings (`JWT_SECRET`, `JWT_EXPIRES_IN`, `JWT_COOKIE_EXPIRES_IN`), the Redis connection, and the email (SMTP) settings.

## 6. Supporting Documentation

- `business-rules.md` — Booking, cancellation, waitlist, and background job rules.
- `data-model.md` — Database collections, fields, and indexes.
- `api-design.md` — Endpoint overview and response conventions.
- `openapi.yaml` — Full OpenAPI specification (also shown at `/api/v1/docs`).
- `permissions.md` — Access control by role, and known gaps.
- `delayedTasks.md` — Deferred tasks and future enhancements.
- `diagrams/` — ERD and sequence diagrams (open with draw.io).
