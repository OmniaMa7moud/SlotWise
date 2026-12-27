# SlotWise — Data Model

## 1. Overview

SlotWise uses MongoDB with Mongoose. The database consists of five collections: `Users`, `Businesses`, `Services`, `Bookings`, and `Waitlist`.

The relationships are shown in [`diagrams/slotwise-erd.drawio`](diagrams/slotwise-erd.drawio). Source of truth: the schemas in `models/`.

**Conventions**

- All dates are stored and compared in **UTC**. There is no per-business timezone yet.
- Prices are stored in **EGP as plain numbers** (for example `150`), not in piastres.
- `Businesses`, `Services`, `Bookings`, and `Waitlist` use Mongoose `timestamps` (`createdAt`, `updatedAt`). `Users` has no timestamps.
- The flag name is `isActive` on `Businesses` and `Services`, and `active` on `Users`.

## 2. Users

Stores customer, owner, and admin accounts. Model: `models/userModel.js`.

| Field                  | Type          | Required | Description                                                                |
| ---------------------- | ------------- | -------- | -------------------------------------------------------------------------- |
| `_id`                  | ObjectId      | Yes      | Unique user identifier                                                     |
| `name`                 | String        | Yes      | User's name (trimmed)                                                      |
| `email`                | String        | Yes      | Unique, lowercase, validated email address                                 |
| `role`                 | String (enum) | No       | `customer` (default), `owner`, or `admin`                                  |
| `password`             | String        | Yes      | bcrypt hash (cost 12), minimum 8 characters, `select: false`              |
| `passwordConfirm`      | String        | Yes      | Must equal `password`. Validated, then discarded before saving             |
| `passwordChangedAt`    | Date          | No       | Set when an existing user changes their password                           |
| `passwordResetToken`   | String        | No       | SHA-256 hash of the emailed reset token                                    |
| `passwordResetExpires` | Date          | No       | Reset token expiry (10 minutes after request)                              |
| `active`               | Boolean       | No       | Default `true`, `select: false`. Stored, but not yet checked on requests   |
| `tokenVersion`         | Number        | No       | Default `0`. Incremented on logout to invalidate all issued tokens         |

`password`, `passwordConfirm`, `active`, `tokenVersion`, `__v`, and `id` are removed from JSON responses.

**Validation**

- Email must be valid and unique.
- Password is hashed in a `pre("save")` hook only when it was modified.
- Signup only accepts `name`, `email`, `password`, and `passwordConfirm`, so new users are always `customer`.

**Indexes**

- Unique index on `email`.

## 3. Businesses

Stores business profiles, ownership, address, and weekly working hours. Model: `models/businessModel.js`.

| Field          | Type             | Required | Description                                         |
| -------------- | ---------------- | -------- | --------------------------------------------------- |
| `_id`          | ObjectId         | Yes      | Unique business identifier                          |
| `name`         | String           | Yes      | Unique business name                                |
| `email`        | String           | Yes      | Unique, lowercase, validated email address          |
| `owner`        | ObjectId         | Yes      | Reference to `Users`                                |
| `isActive`     | Boolean          | No       | Default `true`                                      |
| `address`      | Object           | Yes      | `street`, `city`, `country` (all required strings)  |
| `workingHours` | Array of objects | Yes      | Exactly 7 entries, one per weekday                  |
| `phone`        | String           | No       | Unique                                              |
| `description`  | String           | No       | Business description                                |
| `category`     | String           | No       | Business category                                   |
| `createdAt`    | Date             | Yes      | Set automatically                                   |
| `updatedAt`    | Date             | Yes      | Set automatically                                   |

### Working Hours

Each entry contains:

| Field      | Type    | Description                                                                |
| ---------- | ------- | -------------------------------------------------------------------------- |
| `day`      | String  | `Sunday` … `Saturday` (required)                                           |
| `open`     | String  | `HH:mm`, required unless `isClosed` is `true`                              |
| `close`    | String  | `HH:mm`, required unless `isClosed` is `true`, must be later than `open`   |
| `isClosed` | Boolean | Default `false`. A closed day keeps its entry                              |

**Validation**

- `workingHours` must contain exactly 7 entries and each weekday must appear once.
- Times must match `HH:mm` (`00:00`–`23:59`).
- Closing time must be later than opening time.
- Working hours are interpreted in UTC.

**Indexes**

- Index on `owner`.
- Unique indexes on `name`, `email`, and `phone`.

## 4. Services

Stores the services offered by each business. Model: `models/serviceModel.js`.

| Field         | Type     | Required | Description                                                    |
| ------------- | -------- | -------- | -------------------------------------------------------------- |
| `_id`         | ObjectId | Yes      | Unique service identifier                                      |
| `business`    | ObjectId | Yes      | Reference to `Businesses`                                      |
| `owner`       | ObjectId | No       | Reference to `Users`. Used by `GET /services/mine`             |
| `name`        | String   | Yes      | Service name (unique within the business)                      |
| `description` | String   | No       | Service description                                            |
| `duration`    | Number   | Yes      | Minutes. Minimum 30 and a multiple of 30                       |
| `price`       | Number   | Yes      | Price in EGP. Minimum 10                                       |
| `isActive`    | Boolean  | No       | Default `true`. Inactive services cannot be booked             |
| `createdAt`   | Date     | Yes      | Set automatically                                              |
| `updatedAt`   | Date     | Yes      | Set automatically                                              |

**Indexes**

- Compound index on `business` and `isActive`.
- Unique compound index on `business` and `name`. Two businesses can have a service with the same name.

## 5. Bookings

Stores appointments and a copy of the service details agreed at booking time. Model: `models/bookingModel.js`.

| Field          | Type          | Required | Description                                                       |
| -------------- | ------------- | -------- | ----------------------------------------------------------------- |
| `_id`          | ObjectId      | Yes      | Unique booking identifier                                         |
| `business`     | ObjectId      | Yes      | Reference to `Businesses`                                         |
| `customer`     | ObjectId      | Yes      | Reference to `Users`                                              |
| `service`      | ObjectId      | Yes      | Reference to `Services`                                           |
| `businessName` | String        | Yes      | Business name at booking time                                     |
| `serviceName`  | String        | Yes      | Service name at booking time                                      |
| `duration`     | Number        | Yes      | Agreed duration in minutes (multiple of 30)                       |
| `price`        | Number        | Yes      | Agreed price in EGP (minimum 10)                                  |
| `status`       | String (enum) | No       | `pending` (default), `confirmed`, `cancelled`, or `completed`     |
| `startTime`    | Date          | Yes      | Appointment start (UTC)                                           |
| `endTime`      | Date          | Virtual  | Not stored. Calculated as `startTime + duration`                  |
| `createdAt`    | Date          | Yes      | Set automatically                                                 |
| `updatedAt`    | Date          | Yes      | Set automatically                                                 |

The snapshot fields (`businessName`, `serviceName`, `duration`, `price`) are stored flat on the booking, so historical bookings stay correct even if the service later changes.

**Validation**

- The server calculates `endTime` from the service duration.
- `bookingService` validates the future start time, working hours, and overlap with existing `pending` and `confirmed` bookings before creating a booking.
- Overlap checks use the strict rule `existingStart < newEnd` and `existingEnd > newStart`, so back-to-back bookings are allowed.

**Indexes**

- Compound index on `customer` and `startTime`.
- Compound index on `business` and `startTime`.
- Index on `service`.

These indexes support common queries. They do not prevent overlapping appointments, which is checked in application code.

## 6. Waitlist

Stores customer requests for one exact time slot. Model: `models/waitlistModel.js`.

| Field                | Type          | Required | Description                                                         |
| -------------------- | ------------- | -------- | ------------------------------------------------------------------- |
| `_id`                | ObjectId      | Yes      | Unique waitlist entry identifier                                    |
| `customer`           | ObjectId      | Yes      | Reference to `Users`                                                |
| `business`           | ObjectId      | Yes      | Reference to `Businesses`                                           |
| `service`            | ObjectId      | Yes      | Reference to `Services`                                             |
| `requestedStartTime` | Date          | Yes      | The exact appointment start the customer wants                      |
| `status`             | String (enum) | No       | `waiting` (default), `booked`, or `cancelled`                       |
| `booking`            | ObjectId      | No       | Reference to `Bookings`. Set when the entry becomes `booked`        |
| `createdAt`          | Date          | Yes      | Set automatically. Defines queue order (oldest first)               |
| `updatedAt`          | Date          | Yes      | Set automatically                                                   |

**Validation**

- A customer cannot have two `waiting` or `booked` entries for the same service and exact start time (partial unique index).
- The service and business must exist and be active.
- The requested time must pass the same working-hours rules as a booking. An occupied slot is allowed, because that is the reason to join the waitlist.

**Indexes**

- Unique partial index on `customer`, `service`, `requestedStartTime` where `status` is `waiting` or `booked`.
- Compound index on `business`, `status`, `requestedStartTime`.
- Compound index on `service`, `status`, `requestedStartTime`.
- Compound index on `customer` and `createdAt` (descending).
- Index on `booking`.

## 7. Relationships

- One `User` (owner) has many `Businesses`.
- One `Business` has many `Services`.
- One `Business` has many `Bookings` and many `Waitlist` entries.
- One `Service` has many `Bookings` and many `Waitlist` entries.
- One `User` (customer) has many `Bookings` and many `Waitlist` entries.
- A `Waitlist` entry optionally points to the `Booking` created for it (`booking`).

## 8. General Validation Rules

- Required fields must not be missing or empty.
- Email addresses must be unique per collection (`Users` and `Businesses`).
- Service durations must be a multiple of 30 minutes.
- Enum fields must use an allowed value.
- References are not checked by MongoDB. Controllers and services verify them and check authorization.
- Booking availability and overlap rules are enforced by application logic, not just field validation.
