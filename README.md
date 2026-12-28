# SlotWise

**SlotWise** is a backend appointment-booking and waitlist-management application for service-based businesses. It provides APIs for managing businesses, services, bookings, and customer waitlists, with asynchronous processing for waitlist workflows.

> This README documents the architecture and business rules established during development. Before publishing, verify route inventory, environment variable names, scripts, and request/response examples against the current source. Waitlist paths below were confirmed during development; other endpoint paths are deliberately not guessed.

## Contents

- [Overview](#overview)
- [Roles](#roles)
- [Technology stack](#technology-stack)
- [Architecture](#architecture)
- [Domain model](#domain-model)
- [Business rules](#business-rules)
- [Key workflows](#key-workflows)
- [API documentation](#api-documentation)
- [Local setup](#local-setup)
- [Running the application](#running-the-application)
- [Testing](#testing)
- [Security and reliability](#security-and-reliability)
- [Scope and future improvements](#scope-and-future-improvements)

## Overview

SlotWise supports customers who want to book services and business owners who manage availability and booking requests. If a requested slot is occupied, a customer can join a waitlist. When a booking is cancelled or rejected, a background job can process waiting entries for that slot.

## Roles

| Role       | Responsibilities                                                                                    |
| ---------- | --------------------------------------------------------------------------------------------------- |
| `customer` | Browse active businesses/services, create and manage own bookings, and manage own waitlist entries. |
| `owner`    | Manage owned businesses and services; review bookings and waitlist entries for those businesses.    |
| `admin`    | Role reserved in the user model; admin-specific workflows are outside current scope.                |

## Technology stack

| Technology           | Purpose                                                     |
| -------------------- | ----------------------------------------------------------- |
| Node.js / Express.js | Runtime, HTTP server, REST API and routing                  |
| MongoDB / Mongoose   | Persistent document storage, schemas, validation and models |
| JWT / bcrypt         | Authentication tokens and password hashing                  |
| Redis / BullMQ       | Queue backing store and asynchronous job processing         |
| Nodemailer           | Email notifications                                         |
| Swagger / OpenAPI    | API contract and endpoint documentation                     |
| Insomnia             | Manual API development and testing                          |

## Architecture

```mermaid
flowchart LR
    Client[Client / Insomnia] --> API[Express REST API]
    API --> Routes[Routes and middleware]
    Routes --> Controllers[Controllers]
    Controllers --> Services[Business logic]
    Services --> DB[(MongoDB)]
    Services --> Producer[BullMQ producer]
    Producer <--> Redis[(Redis)]
    Redis --> Worker[Independent worker process]
    Worker --> DB
    Worker --> Mail[Nodemailer / SMTP]
```

**Responsibilities**

- Routes and middleware map HTTP requests and apply authentication/role restrictions.
- Controllers handle HTTP concerns and delegate operations.
- Services encapsulate booking and waitlist business workflows.
- Mongoose models represent users, businesses, services, bookings, and waitlist entries.
- Queue producers enqueue background jobs.
- Independent workers consume BullMQ jobs.
- MongoDB stores application records; Redis stores queue/job state.

The API server and workers run as separate Node.js processes. A worker must establish its own MongoDB connection; it cannot reuse the API process's in-memory connection.

Suggested conceptual layout (adjust to match the repository):

```text
src/
├── config/
├── controllers/
├── models/
├── queues/
├── routes/
├── services/
└── workers/
```

## Domain model

- **User:** identity, credentials, and role.
- **Business:** belongs to an owner; contains business details, activation state, and working hours.
- **Service:** belongs to a business; defines name, duration, price, and activation state.
- **Booking:** associates a customer, business, and service with a requested start time and lifecycle status. Relevant service details can be stored as a historical snapshot.
- **Waitlist entry:** associates a customer, business, service, and requested start time. It tracks `waiting`, `booked`, or `cancelled` and may reference a booking created through waitlist processing.

```mermaid
erDiagram
    USER ||--o{ BUSINESS : owns
    BUSINESS ||--o{ SERVICE : offers
    USER ||--o{ BOOKING : requests
    BUSINESS ||--o{ BOOKING : receives
    SERVICE ||--o{ BOOKING : describes
    USER ||--o{ WAITLIST : joins
    BUSINESS ||--o{ WAITLIST : has
    SERVICE ||--o{ WAITLIST : requested_for
    BOOKING o|--o| WAITLIST : may_link
```

## Business rules

### Business and service

1. A business belongs to an owner; owners can manage only their own businesses.
2. A service belongs to one business.
3. Service names are unique within the same business.
4. A service can be created only under an existing business owned by the authenticated owner.
5. A service cannot be created under an inactive business.
6. Deactivating a business deactivates all its services; activating it reactivates those services.
7. Customers should only discover and book active businesses and services.

### Time and availability

1. Booking times are handled in UTC.
2. Business working days use a fixed weekday enumeration.
3. Service durations are variable, use 30-minute increments, and have a 30-minute minimum.
4. Availability checks account for overlapping intervals, not only identical start times.
5. Pending and confirmed bookings block availability.
6. Cancelled and rejected bookings do not block availability.

### Booking

1. A new customer booking starts with `pending` status.
2. The business owner must confirm or reject a pending booking.
3. Only the owner of the related business can perform owner booking decisions.
4. Customers access only their own bookings; owners access bookings for their businesses.
5. Clients must not assign privileged fields such as customer identity or booking status; the server derives or validates trusted fields.
6. Invalid or repeated state transitions are rejected.
7. Pending bookings do not currently have an automatic expiration policy.

### Waitlist

1. A customer requests a specific service and exact start time.
2. If the slot is available, the workflow can create a pending booking immediately.
3. If the slot is occupied, an entry is created with `waiting` status.
4. Duplicate active requests by the same customer for the same service and requested start time are prevented.
5. When a booking is cancelled or rejected, a job is enqueued for the relevant business and start time.
6. The worker considers the oldest eligible waiting entry first.
7. Before allocating a slot, the worker re-checks business/service activation and availability.
8. A successful allocation creates a pending booking, links it to the waitlist entry, and marks the entry `booked`.
9. Customers manage their own entries; owners see waiting entries for businesses they own.
10. Deactivation cancels affected waiting entries. Cancelled entries are not automatically reactivated.
11. Cancelling a waitlist entry linked to a pending booking also cancels that pending booking. Confirmed-booking cancellation must follow the booking cancellation policy.

## Key workflows

### Booking request

```mermaid
flowchart TD
    A[Customer requests a booking] --> B[Validate service and business]
    B --> C[Check active state and working hours]
    C --> D[Check overlapping bookings]
    D --> E{Slot available?}
    E -- Yes --> F[Create pending booking]
    E -- No --> G[Use waitlist workflow]
```

### Waitlist processing

```mermaid
flowchart TD
    A[Booking cancelled or rejected] --> B[Enqueue BullMQ job]
    B --> C[Redis stores job state]
    C --> D[Independent worker consumes job]
    D --> E[Find oldest eligible waiting entry]
    E --> F[Re-check active resources and availability]
    F --> G{Eligible and available?}
    G -- Yes --> H[Create pending booking]
    H --> I[Link booking and mark entry booked]
    G -- No --> J[Leave/continue according to processing rules]
```

BullMQ processing should be treated as at-least-once: a job may be retried or processed more than once. Database operations must protect against duplicate active bookings, including races between API requests and workers.

## Sequence diagrams

The sequence diagrams below split the main synchronous and asynchronous flows into two readable parts.

### Part 1 — Customer booking request

```mermaid
sequenceDiagram
    autonumber
    actor Customer
    participant API as Express API
    participant Logic as Booking logic
    participant DB as MongoDB

    Customer->>API: Submit booking request
    API->>API: Authenticate and authorize
    API->>Logic: Validate booking request
    Logic->>DB: Load service and business
    DB-->>Logic: Service and business data
    Logic->>Logic: Validate active state and working hours
    Logic->>DB: Check overlapping pending/confirmed bookings
    DB-->>Logic: Existing bookings / availability result
    alt Slot available
        Logic->>DB: Create pending booking
        DB-->>Logic: Persisted booking
        Logic-->>API: Booking result
        API-->>Customer: Success response
    else Slot unavailable
        Logic-->>API: Slot unavailable / waitlist path
        API-->>Customer: Conflict or waitlist response
    end
```

### Part 2 — Waitlist processing after cancellation or rejection

```mermaid
sequenceDiagram
    autonumber
    actor Actor as Customer / business owner
    participant API as Express API
    participant DB as MongoDB
    participant Queue as BullMQ / Redis
    participant Worker as Waitlist worker

    Actor->>API: Cancel or reject booking
    API->>DB: Apply valid booking status transition
    DB-->>API: Updated booking
    API->>Queue: Enqueue waitlist-processing job
    Queue-->>API: Job accepted
    Note over Queue,Worker: Worker runs as a separate process
    Worker->>Queue: Fetch next available job
    Queue-->>Worker: Business and requested slot
    Worker->>DB: Find oldest eligible waiting entry
    DB-->>Worker: Candidate entry
    Worker->>DB: Re-check business/service state and slot availability
    DB-->>Worker: Current state
    alt Candidate still eligible and slot is free
        Worker->>DB: Create pending booking
        Worker->>DB: Link booking and mark waitlist entry booked
        DB-->>Worker: Persisted result
    else Slot no longer available / candidate ineligible
        Worker->>DB: Apply skip/continue policy
        DB-->>Worker: Updated processing state
    end
```

**Reliability note:** Redis/BullMQ job delivery is not a substitute for database consistency. Jobs may be retried, and API requests may race with workers. The booking operation must enforce availability and idempotency at the database/business-logic level. The database update and queue publication are also separate operations; a transactional outbox is a potential future reliability improvement.

## API documentation

The API base path used in the project is `/api/v1`. JWT authentication is applied to protected routes.

### Confirmed waitlist routes

| Method   | Endpoint                    | Access                                      | Purpose                                                                   |
| -------- | --------------------------- | ------------------------------------------- | ------------------------------------------------------------------------- |
| `POST`   | `/api/v1/waitlist/`         | Customer                                    | Join a waitlist or initiate immediate booking when the slot is available. |
| `GET`    | `/api/v1/waitlist/`         | Authenticated user                          | Retrieve the current user's entries.                                      |
| `GET`    | `/api/v1/waitlist/business` | Owner                                       | Retrieve waiting entries for businesses owned by the current owner.       |
| `GET`    | `/api/v1/waitlist/:id`      | Customer/owner, with resource authorization | Retrieve one entry.                                                       |
| `DELETE` | `/api/v1/waitlist/:id`      | Customer/owner, with resource authorization | Cancel an entry according to cancellation rules.                          |

**Route ordering:** register `/business` before `/:id` so the static route is not interpreted as an ID.

### User, Business, Service, and Booking routes

Add the exact method/path/access/request/response tables from the current Express routers before publishing. Their paths and payload schemas are not guessed in this draft.

### OpenAPI / Swagger

Document each endpoint's method/path, authentication, role restrictions, parameters, request body, success response, and error responses. Reuse schemas under `components/schemas` with `$ref` references.

Example:

```yaml
responses:
  "200":
    description: Logged in successfully
    content:
      application/json:
        schema:
          $ref: "#/components/schemas/LoginResponse"
```

## Local setup

### Prerequisites

- Node.js version supported by the project.
- MongoDB database (local or MongoDB Atlas).
- Redis instance (local or managed Redis).
- SMTP credentials or a test SMTP inbox for email delivery.

### Install

```bash
git clone <repository-url>
cd SlotWise
npm install
```

Create `.env` using the exact variable names read by the current configuration code. Illustrative categories (not verified variable names):

```dotenv
NODE_ENV=development
PORT=<api-port>
DATABASE=<mongodb-connection-string>
JWT_SECRET=<strong-secret>
JWT_EXPIRES_IN=<token-lifetime>
REDIS_HOST=<redis-host>
REDIS_PORT=<redis-port>
REDIS_PASSWORD=<redis-password>
REDIS_TLS=true
EMAIL_HOST=<smtp-host>
EMAIL_PORT=<smtp-port>
EMAIL_USERNAME=<smtp-username>
EMAIL_PASSWORD=<smtp-password>
```

Do not commit `.env` or real credentials. Add an `.env.example` with placeholders using the exact names expected by the source.

## Running the application

Run the API and workers independently. Confirm the script names in `package.json`:

```bash
# Terminal 1: API
npm run dev

# Terminal 2: booking/waitlist worker
npm run worker:booking

# Terminal 3: email worker, if configured separately
npm run worker:email
```

If worker scripts are not defined, add scripts pointing to the actual worker entry files. Do not start workers by importing them into `app.js`.

## Testing

Manual API testing has been performed with Insomnia. Important end-to-end scenarios include:

- Registration, login, token validation, and role restrictions.
- Business ownership and activation/deactivation.
- Service ownership, uniqueness, and active-state validation.
- Booking creation, status transitions, and overlapping availability checks.
- Customer/owner resource-access boundaries.
- Waitlist joining, duplicate prevention, cancellation, and retrieval.
- Redis connectivity, job enqueueing, worker processing, and failure handling.
- Cancellation/rejection → queued job → worker → pending booking.
- Email job enqueueing and delivery.
- Races between customer booking requests and waitlist processing.

Add the actual automated test framework, command, and coverage summary only after those tests have been implemented and run.

## Security and reliability

- Never commit secrets or credentials.
- Do not trust client-supplied customer, owner, business, or status fields when the server should derive or validate them.
- Validate ObjectIds and request payloads.
- Enforce ownership checks for nested resources.
- Ensure query filtering cannot override authorization constraints such as owner scope or active-state restrictions.
- Configure Redis with a queue-compatible eviction policy.
- Treat jobs as at-least-once, not exactly-once.
- MongoDB writes and Redis enqueue operations are separate operations. A transactional outbox is a potential future improvement to close the gap if a database write succeeds but job publication fails.

## Scope and future improvements

Currently outside the agreed scope:

- Admin-specific endpoints and authorization workflows.
- Automatic expiration of pending bookings.
- Automatic booking completion.
- Bulk service creation.
- Automatic reactivation of cancelled waitlist entries.

Potential improvements include stronger atomicity around competing booking attempts, idempotent worker operations, a transactional outbox, and automated integration/race-condition tests.

## Project status

SlotWise is an evolving backend project. Keep this README aligned with the current repository and distinguish implemented, tested, and planned functionality.
