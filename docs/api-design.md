# SlotWise — API Design

## 1. Overview

SlotWise provides a REST API for authentication, business and service management, appointment booking, availability checking, and waitlist management.

| Item             | Value                                                                  |
| ---------------- | ---------------------------------------------------------------------- |
| **Base URL**     | `/api/v1` (local: `http://localhost:8000/api/v1`)                      |
| **Content type** | `application/json`                                                     |
| **Auth**         | JWT in the `Authorization: Bearer <token>` header                      |
| **Live docs**    | Swagger UI at `/api/v1/docs`                                           |
| **Spec file**    | [`openapi.yaml`](openapi.yaml) — the exact request and response shapes |

This file is the overview. Use Swagger UI or `openapi.yaml` for field-level details.

## 2. Health

| Method | Endpoint  | Description  | Access |
| ------ | --------- | ------------ | ------ |
| GET    | `/health` | Health check | Public |

## 3. Users and Authentication

| Method | Endpoint                         | Description                          | Access        |
| ------ | -------------------------------- | ------------------------------------ | ------------- |
| POST   | `/users`                         | Sign up (always creates a customer)  | Public        |
| POST   | `/users/login`                   | Log in and receive a JWT             | Public        |
| PATCH  | `/users/logout`                  | Log out (invalidates all tokens)     | Authenticated |
| POST   | `/users/forgot-password`         | Email a password reset token         | Public        |
| PATCH  | `/users/reset-password/:token`   | Reset the password using the token   | Public        |
| PATCH  | `/users/update-password`         | Change the password (needs current)  | Authenticated |
| GET    | `/users/me`                      | Get the current user                 | Authenticated |
| GET    | `/users/:id`                     | Get a user by ID                     | Admin         |

- Signup accepts only `name`, `email`, `password`, and `passwordConfirm`. Users cannot choose a role.
- Login, signup, reset-password, and update-password return `{ status, token }` and also set an httpOnly `jwt` cookie.
- Logout increments the user's `tokenVersion`, so every previously issued token stops working.

## 4. Businesses

| Method | Endpoint                      | Description                                  | Access          |
| ------ | ----------------------------- | -------------------------------------------- | --------------- |
| POST   | `/businesses`                 | Create a business                            | Owner           |
| GET    | `/businesses`                 | List businesses (customers see active only)  | Customer, Admin |
| GET    | `/businesses/mine`            | List the current owner's businesses          | Owner           |
| GET    | `/businesses/mine/:id`        | Get one of the owner's businesses            | Owner           |
| GET    | `/businesses/:id`             | Get business details                         | Customer, Admin |
| PATCH  | `/businesses/:id`             | Update business details                      | Owner           |
| PATCH  | `/businesses/:id/activate`    | Activate a business and all its services     | Owner           |
| PATCH  | `/businesses/:id/deactivate`  | Deactivate a business (see side effects)     | Owner           |

Deactivation cancels waiting waitlist entries, cancels pending and confirmed bookings, and deactivates all services of the business.

## 5. Services

| Method | Endpoint                    | Description                                 | Access          |
| ------ | --------------------------- | ------------------------------------------- | --------------- |
| POST   | `/services`                 | Create a service for an owned, active business | Owner        |
| GET    | `/services`                 | List services (customers see active only)   | Customer, Admin |
| GET    | `/services/mine`            | List the current owner's services           | Owner           |
| GET    | `/services/mine/:id`        | Get one of the owner's services             | Owner           |
| GET    | `/services/:id`             | Get service details                         | Customer, Admin |
| PATCH  | `/services/:id`             | Update a service                            | Owner           |
| PATCH  | `/services/:id/activate`    | Activate a service                          | Owner           |
| PATCH  | `/services/:id/deactivate`  | Deactivate a service (see side effects)     | Owner           |

Service duration is in minutes (a multiple of 30, minimum 30). Price is a number in EGP (minimum 10). Deactivation cancels the service's waiting waitlist entries and pending/confirmed bookings.

## 6. Availability

| Method | Endpoint                               | Description                                  | Access |
| ------ | -------------------------------------- | -------------------------------------------- | ------ |
| GET    | `/bookings/availability/:serviceId`    | Free 30-minute-step slots for one week (UTC) | Public |

**Query parameters**

- `week` — Required. Any date inside the wanted week, in `YYYY-MM-DD` format. The API returns that Monday–Sunday week.

The API considers service duration, business working hours, and existing pending/confirmed bookings. Availability is informational; the server checks again when a booking is created.

## 7. Bookings

| Method | Endpoint                  | Description                                           | Access                              |
| ------ | ------------------------- | ----------------------------------------------------- | ----------------------------------- |
| POST   | `/bookings`               | Create a pending booking (`service`, `date`)          | Authenticated                       |
| GET    | `/bookings`               | List bookings (customers see only their own)          | Customer, Admin                     |
| GET    | `/bookings/mine`          | List bookings of the owner's businesses               | Owner                               |
| GET    | `/bookings/mine/:id`      | Get one booking of the owner's businesses             | Owner                               |
| GET    | `/bookings/:id`           | Get booking details                                   | Customer who booked                 |
| PATCH  | `/bookings/:id`           | Update a booking's fields                             | Owner                               |
| PATCH  | `/bookings/:id/cancel`    | Cancel a pending or confirmed booking                 | Customer who booked, or the owner   |
| PATCH  | `/bookings/:id/confirm`   | Confirm a pending booking                             | Owner                               |
| PATCH  | `/bookings/:id/reject`    | Reject a pending booking                              | Owner                               |
| PATCH  | `/bookings/:id/complete`  | Complete a confirmed booking after its end time       | Owner                               |

The server calculates the end time and captures the business name, service name, duration, and price. It checks working hours and prevents overlapping bookings before saving. See `business-rules.md` for the status rules.

## 8. Waitlist

| Method | Endpoint          | Description                                             | Access   |
| ------ | ----------------- | ------------------------------------------------------- | -------- |
| POST   | `/waitlist`       | Join the waitlist for a slot (`service`, `requestedStartTime`) | Customer |
| GET    | `/waitlist`       | List the current customer's entries                     | Customer |
| GET    | `/waitlist/:id`   | List waiting entries of the owner's businesses (the path value is ignored) | Owner |
| PATCH  | `/waitlist/:id`   | Cancel a waitlist entry                                 | Customer |

If the requested slot is free, the API creates a pending booking immediately (`immediatelyBooked: true`). If not, the customer waits and is booked automatically by a background job when the slot is released.

## 9. List Endpoints: Filtering, Sorting, Pagination

List endpoints for businesses, services, and bookings support these query parameters:

| Parameter              | Example                 | Description                                           |
| ---------------------- | ----------------------- | ----------------------------------------------------- |
| any field              | `?status=pending`       | Filter by an exact field value                        |
| `sort`                 | `?sort=-createdAt,name` | Comma-separated fields, `-` for descending            |
| `fields`               | `?fields=name,email`    | Fields to return                                      |
| `page`, `limit`        | `?page=2&limit=20`      | Pagination (defaults: page 1, limit 100)              |

Default sort is newest first (`-createdAt`). The waitlist endpoints do not use these parameters.

`APIFeatures` also rewrites `gte`, `gt`, `lte`, and `lt` into MongoDB operators, but Express 5 does not parse the `field[gte]=value` syntax by default, so comparison filters are not usable until the query parser is configured.

## 10. Response Format

Success responses use a `status` field and a `data` field. The `data` shape depends on the endpoint:

| Endpoint type            | Shape                                                    |
| ------------------------ | -------------------------------------------------------- |
| List                     | `{ status, results, data: [ ... ] }`                     |
| Get one                  | `{ status, data: { ... } }`                              |
| Update (business/service/booking) | `{ status, data: { updatedDoc } }`              |
| Booking actions          | `{ status, data: { booking } }`                          |
| Waitlist                 | `{ status, data: { entries } }` or `{ status, message, data: { waitlistEntry, ... } }` |
| Auth                     | `{ status, token }`                                      |

The `status` text is not fully consistent yet (`success`, `Success`, `Success !`).

## 11. Error Handling

| Status                      | Meaning                                               |
| --------------------------- | ----------------------------------------------------- |
| `200 OK`                    | Request successful                                    |
| `201 Created`               | Resource created                                      |
| `400 Bad Request`           | Invalid input, invalid ID format, or invalid state    |
| `401 Unauthorized`          | Missing, invalid, or expired token                    |
| `403 Forbidden`             | Insufficient permissions or not the owner             |
| `404 Not Found`             | Resource not found                                    |
| `409 Conflict`              | Time slot taken, duplicate value, or status conflict  |
| `500 Internal Server Error` | Unexpected server error                               |

Error responses use `{ "status": "fail" | "error", "message": "..." }`.

- `fail` is used for 4xx client errors and `error` for 5xx.
- In `development` mode the response also includes `error` and `stack`.
- Validation errors (`400`), duplicate values (`409`), and invalid IDs (`400`) are converted only when `NODE_ENV=production`. In development they return `500` with the full error.

## 12. API Design Notes

- Protected endpoints need `Authorization: Bearer <token>`. Public endpoints are `/health`, signup, login, forgot/reset password, and availability.
- The backend enforces roles with `restrictTo` and resource ownership inside the controllers. See `permissions.md`.
- Request bodies are validated by the Mongoose schemas and services.
- Booking creation checks for overlapping bookings, but the check is not yet concurrency-safe at the database level. See `delayedTasks.md`.
- The API is documented with OpenAPI and Swagger UI, and tested with Insomnia, Jest, and Supertest.

## 13. Not Implemented Yet

These were part of the original design and do not exist in the code:

- Profile update (`PATCH /auth/me`) and a separate `/auth` prefix. Auth lives under `/users`.
- Public (unauthenticated) browsing of businesses and services.
- Nested routes such as `/businesses/:id/services` and `/businesses/:id/bookings`.
- Statistics endpoints (`/businesses/:id/stats`, `/admin/stats`).
- Admin endpoints (`/admin/users`, `/admin/businesses`, status changes).
- Unavailable periods and holidays.
- Pagination metadata (total count, pages).
