# SlotWise — Permissions

## 1. Overview

SlotWise uses role-based access control (RBAC) with three roles: `customer`, `owner`, and `admin`.

The backend verifies permissions on every protected request in two layers:

1. **Authentication** — `authController.protect` reads the `Authorization: Bearer <token>` header, verifies the JWT, loads the user, and rejects the request if the user was deleted, changed their password after the token was issued, or logged out (`tokenVersion` mismatch).
2. **Authorization** — `authController.restrictTo(...roles)` checks the user's role. Resource ownership (for example "is this your business?") is checked inside the controllers and services.

## 2. Roles

### Customer

- Sign up and manage their own password.
- Browse active businesses and services.
- View available appointment times (public).
- Create, view, and cancel their own bookings.
- Join the waitlist, view, and cancel their own waitlist entries.

### Owner

- Manage their own password.
- Create and manage multiple businesses they own, and activate or deactivate them.
- Create, update, activate, and deactivate services of their businesses.
- View their businesses' bookings; confirm, reject, cancel, and complete them.
- View waiting waitlist entries across their businesses.
- Create bookings only for their own businesses.

### Admin

- View any user by ID.
- Read the platform-wide lists of businesses, services, and bookings, and read a business or service by ID.

Admin management features (activating or deactivating users, platform statistics, editing data) are not implemented yet. See `delayedTasks.md`.

## 3. How Roles Are Assigned

- Signup always creates a `customer`. The role is not read from the request body.
- `owner` and `admin` accounts are assigned directly in the database.

## 4. Permission Matrix

`✓` = allowed by role. Ownership notes are in the last column.

| Endpoint                                  | Public | Customer | Owner | Admin | Ownership rule                          |
| ----------------------------------------- | :----: | :------: | :---: | :---: | --------------------------------------- |
| `GET /health`                             |   ✓    |          |       |       |                                         |
| `POST /users` (signup)                    |   ✓    |          |       |       |                                         |
| `POST /users/login`                       |   ✓    |          |       |       |                                         |
| `POST /users/forgot-password`             |   ✓    |          |       |       |                                         |
| `PATCH /users/reset-password/:token`      |   ✓    |          |       |       | Valid, unexpired reset token            |
| `PATCH /users/logout`                     |        |    ✓     |   ✓   |   ✓   | Own account                             |
| `PATCH /users/update-password`            |        |    ✓     |   ✓   |   ✓   | Own account, needs current password     |
| `GET /users/me`                           |        |    ✓     |   ✓   |   ✓   | Own account                             |
| `GET /users/:id`                          |        |          |       |   ✓   |                                         |
| `POST /businesses`                        |        |          |   ✓   |       |                                         |
| `GET /businesses`                         |        |    ✓     |       |   ✓   | Customers see active only               |
| `GET /businesses/:id`                     |        |    ✓     |       |   ✓   |                                         |
| `GET /businesses/mine`                    |        |          |   ✓   |       | Filtered by `owner`                     |
| `GET /businesses/mine/:id`                |        |          |   ✓   |       | Must own the business                   |
| `PATCH /businesses/:id`                   |        |          |   ✓   |       | Must own the business                   |
| `PATCH /businesses/:id/activate`          |        |          |   ✓   |       | See known gaps                          |
| `PATCH /businesses/:id/deactivate`        |        |          |   ✓   |       | Must own the business                   |
| `POST /services`                          |        |          |   ✓   |       | Must own an active business             |
| `GET /services`                           |        |    ✓     |       |   ✓   | Customers see active only               |
| `GET /services/:id`                       |        |    ✓     |       |   ✓   |                                         |
| `GET /services/mine`                      |        |          |   ✓   |       | Filtered by `owner`                     |
| `GET /services/mine/:id`                  |        |          |   ✓   |       | Must own the service's business         |
| `PATCH /services/:id`                     |        |          |   ✓   |       | Must own the service's business         |
| `PATCH /services/:id/activate`            |        |          |   ✓   |       | Must own the service's business         |
| `PATCH /services/:id/deactivate`          |        |          |   ✓   |       | Must own the service's business         |
| `POST /bookings`                          |        |    ✓     |   ✓   |   ✓   | Owners only in their own business       |
| `GET /bookings`                           |        |    ✓     |       |   ✓   | Customers see only their own            |
| `GET /bookings/:id`                       |        |    ✓     |       |       | Must be the customer who booked         |
| `GET /bookings/mine`                      |        |          |   ✓   |       | Bookings of the owner's businesses      |
| `GET /bookings/mine/:id`                  |        |          |   ✓   |       | Must own the booking's business         |
| `GET /bookings/availability/:serviceId`   |   ✓    |          |       |       |                                         |
| `PATCH /bookings/:id`                     |        |          |   ✓   |       | Must own the booking's business         |
| `PATCH /bookings/:id/cancel`              |        |    ✓     |   ✓   |       | Customer who booked, or business owner  |
| `PATCH /bookings/:id/confirm`             |        |          |   ✓   |       | Must own the booking's business         |
| `PATCH /bookings/:id/reject`              |        |          |   ✓   |       | Must own the booking's business         |
| `PATCH /bookings/:id/complete`            |        |          |   ✓   |       | Must own the booking's business         |
| `POST /waitlist`                          |        |    ✓     |       |       |                                         |
| `GET /waitlist`                           |        |    ✓     |       |       | Own entries only                        |
| `GET /waitlist/:id`                       |        |          |   ✓   |       | Waiting entries of own businesses       |
| `PATCH /waitlist/:id`                     |        |    ✓     |       |       | Own entry only                          |

## 5. Resource Ownership

- Each business belongs to exactly one owner, and an owner may own multiple businesses.
- A service belongs to a business; its owner is the owner of that business.
- A booking belongs to a customer and a business. The customer who booked can read and cancel it, and the owner of the business can manage it.
- Customers can access only their own bookings and waitlist entries.
- Admins have read access where the matrix allows it.

## 6. Security Rules

- Authentication is required for all protected operations.
- Users cannot assign themselves a different role at signup.
- Passwords are hashed with bcrypt and are never returned in API responses.
- Logout and password changes invalidate previously issued tokens.
- Password reset tokens are stored only as a SHA-256 hash and expire after 10 minutes.
- The JWT cookie is `httpOnly`, and `secure` in production.
- Owners cannot manage another owner's business or services where ownership is checked (see known gaps).

## 7. Authorization Failures

- `401 Unauthorized` — Missing, invalid, or expired token; the user no longer exists; the password changed after the token was issued; or the user logged out.
- `403 Forbidden` — The user's role is not allowed (`You have No Permission to Perform this Action !`) or the user does not own the resource (`You are not authorized to perform this action!`).
- `404 Not Found` — The requested resource does not exist.

## 8. Known Gaps

These differ from the intended rules and are candidates for fixes:

- **`PATCH /businesses/:id/activate`** has no ownership check, so any owner can activate another owner's business.
- **Update endpoints check ownership after saving.** `PATCH /businesses/:id`, `/services/:id`, and `/bookings/:id` apply the update first and return `403` afterwards, so a non-owner's change may already be stored.
- **`POST /businesses` and `POST /services` read `owner` from the request body** instead of the logged-in user.
- **`PATCH /bookings/:id`** lets an owner change any booking field, bypassing the status rules of confirm, reject, and complete.
- **`GET /bookings/:id`** is allowed for admins by role, but the ownership check only passes for the customer who booked, so admins get `403`.
- **Inactive accounts** (`active: false`) are stored but not rejected by `protect`.
- **List filters** accept any field, so query parameters such as `?owner=<id>` can override the built-in filter on some endpoints.

## 9. Testing

Permissions are tested with Jest and Supertest (`tests/api`) and manually with Insomnia and Swagger UI, using different roles, users, and business ownership scenarios.
