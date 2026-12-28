# 🕒 SlotWise

> **Robust, Event-Driven REST API for Appointment Booking & Automated Waitlist Management**

[![Node.js](https://img.shields.io/badge/Node.js-v18+-68a063?style=flat-square&logo=node.js)](https://nodejs.org/)
[![Express.js](https://img.shields.io/badge/Express.js-5.x-000000?style=flat-square&logo=express)](https://expressjs.com/)
[![MongoDB](https://img.shields.io/badge/MongoDB-Mongoose-47a248?style=flat-square&logo=mongodb)](https://www.mongodb.com/)
[![Redis](https://img.shields.io/badge/Redis-BullMQ-dc382d?style=flat-square&logo=redis)](https://redis.io/)
[![Jest](https://img.shields.io/badge/Tested%20with-Jest%20%26%20Supertest-c21325?style=flat-square&logo=jest)](https://jestjs.io/)
[![OpenAPI](https://img.shields.io/badge/API%20Docs-Swagger%20UI-85ea2d?style=flat-square&logo=swagger)](https://swagger.io/)

---

## 📑 Table of Contents

- [🌟 Overview](#-overview)
- [✨ Key Features](#-key-features)
- [👥 Roles & Permissions](#-roles--permissions)
- [🛠️ Technology Stack](#️-technology-stack)
- [🏛️ System Architecture](#️-system-architecture)
  - [High-Level Architecture](#high-level-architecture)
  - [Architectural Layers](#architectural-layers)
  - [Project Directory Structure](#project-directory-structure)
- [🗄️ Domain Model (ERD)](#️-domain-model-erd)
- [📜 Core Business Rules](#-core-business-rules)
- [🔄 Key Workflows & Sequence Diagrams](#-key-workflows--sequence-diagrams)
  - [1. Synchronous Customer Booking Flow](#1-synchronous-customer-booking-flow)
  - [2. Asynchronous Waitlist Processing Flow](#2-asynchronous-waitlist-processing-flow)
- [📡 API Documentation & Route Inventory](#-api-documentation--route-inventory)
- [⚙️ Environment Variables](#️-environment-variables)
- [💻 Local Setup & Installation](#-local-setup--installation)
- [🏃 Running the Application](#-running-the-application)
- [🧪 Testing Suite](#-testing-suite)
- [🔒 Security & Reliability](#-security--reliability)
- [🔮 Scope & Future Roadmap](#-scope--future-roadmap)
- [📄 License & Author](#-license--author)

---

## 🌟 Overview

**SlotWise** is a production-grade backend appointment booking and waitlist management platform built for service-oriented businesses.

When a customer attempts to book a service at a time slot that is already occupied, SlotWise allows them to join an intelligent **Waitlist**. Whenever an existing booking is cancelled or rejected, the system leverages a decoupled, asynchronous queue worker (BullMQ + Redis) to find the next eligible customer in line, automatically create their pending booking, and dispatch an email notification.

---

## ✨ Key Features

- 🏢 **Multi-Tenant Business & Service Management**: Business owners can register businesses, manage services with custom durations/pricing, and set weekly operating schedules.
- ⏱️ **Timezone-Agnostic UTC Scheduling**: All slot availability calculations and bookings are strictly handled in UTC with 30-minute interval overlaps prevention.
- 📋 **Lifecycle Booking Engine**: Multi-state booking lifecycle (`pending` ➔ `confirmed` / `rejected` / `cancelled` / `completed`).
- ⏳ **Intelligent Automated Waitlist**: FIFO waitlist processing triggered instantly upon cancellations via background workers.
- ⚡ **Asynchronous Job Queues**: Offloads heavy tasks (waitlist slot resolution and email delivery) to BullMQ background workers backed by Redis.
- 🔐 **Secure Auth & RBAC**: JWT-based authentication, password reset flows, and role-based route guards (`customer`, `owner`, `admin`).
- 📖 **Interactive API Documentation**: Live Swagger/OpenAPI documentation served natively at `/api/v1/docs`.

---

## 👥 Roles & Permissions

| Role           | Badges            | Responsibilities & Capabilities                                                                                                                 |
| -------------- | ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| **`customer`** | 👤 Customer       | Browse active businesses/services, view slot availability, create & cancel own bookings, join & manage waitlist entries.                        |
| **`owner`**    | 👔 Business Owner | Register and manage businesses, configure operating hours, manage services, approve/reject/complete customer bookings, view business waitlists. |
| **`admin`**    | 🛡️ Administrator  | System-level governance, view all users/businesses/bookings across the platform.                                                                |

---

## 🛠️ Technology Stack

| Category                  | Technology                     | Usage in Project                                              |
| ------------------------- | ------------------------------ | ------------------------------------------------------------- |
| **Runtime & Framework**   | **Node.js** & **Express.js 5** | RESTful HTTP API server, routing, custom middleware           |
| **Database & ODM**        | **MongoDB** & **Mongoose 9**   | Document schema validation, indexing, relational population   |
| **Message Queue & Cache** | **Redis** & **BullMQ 6**       | Distributed background queues for waitlist & email processing |
| **Security & Auth**       | **JWT** & **bcrypt**           | Stateless token auth, authorization, password hashing         |
| **Email Delivery**        | **Nodemailer**                 | Transactional booking confirmations and password reset emails |
| **Documentation**         | **Swagger UI** & **YAML**      | OpenAPI 3.0 specification interactive documentation           |
| **Testing Framework**     | **Jest** & **Supertest**       | Unit testing, integration testing, and API coverage reports   |
| **Process Orchestration** | **Concurrently**               | Parallel execution of API server and worker processes in dev  |

---

## 🏛️ System Architecture

### High-Level Architecture

SlotWise follows a **Layered Architecture** with an **Event-Driven Asynchronous Worker** pattern:

```mermaid
flowchart TB
    subgraph ClientLayer [Client & Documentation Layer]
        Client[Client Applications / Insomnia / Mobile]
        Swagger[Swagger UI / OpenAPI Documentation]
    end

    subgraph APIServer [Express.js REST API Server Process]
        App[Express App / app.js]
        Routes[Routers /routes]
        Auth[Auth & RBAC Middleware]
        Controllers[Controllers /controllers]
        Services[Services /src/services]
        Utils[Utils & Helpers /utils]
        Producers[BullMQ Queue Producers /src/queues]
    end

    subgraph DataStorage [Storage & Message Broker Layer]
        MongoDB[(MongoDB / Mongoose ODM)]
        Redis[(Redis - Job Store & Queue Broker)]
    end

    subgraph BackgroundWorkers [Independent Background Worker Processes]
        BookingWorker[Booking & Waitlist Worker /src/workers/bookingWorker.js]
        EmailWorker[Email Notification Worker /src/workers/emailWorker.js]
    end

    subgraph ExternalServices [External Services]
        SMTP[SMTP Email Server / Nodemailer]
    end

    Client --> App
    Swagger --> App
    App --> Routes
    Routes --> Auth
    Auth --> Controllers
    Controllers --> Services
    Services --> Utils
    Services --> MongoDB
    Services --> Producers
    Producers --> Redis

    Redis <--> BookingWorker
    BookingWorker --> MongoDB
    BookingWorker -. Enqueue Email .-> Producers

    Redis <--> EmailWorker
    EmailWorker --> SMTP
```

### Architectural Layers

- **Routing & Middleware**: Maps HTTP endpoints, extracts JWT tokens, verifies roles, and catches validation errors.
- **Controllers & Factory Handlers**: Handles HTTP request/response payloads, maps status codes, and interacts with domain services and [`handlerFactory`](controllers/handlerFactory.js:1).
- **Service Layer**: Encapsulates business logic such as availability computations, working hours validation, and waitlist allocations.
- **Queue Producers & Consumers**:
  - `bookingQueue`: Receives `process-waitlist` events when slots are freed.
  - `emailQueue`: Handles outgoing email jobs asynchronously without blocking HTTP response cycles.
- **Independent Processes**: The API server and background workers execute in dedicated Node.js processes, maintaining separate DB connections.

### Project Directory Structure

```text
SlotWise/
├── app.js                         # Express application initialization & middleware setup
├── server.js                      # HTTP server startup & database connection lifecycle
├── package.json                   # Dependencies, scripts, and project metadata
├── controllers/                   # Request handling & HTTP response controllers
│   ├── authController.js          # Authentication, token generation, password resets
│   ├── bookingController.js       # Booking lifecycle actions & availability checks
│   ├── businessController.js      # Business management & activation
│   ├── errorControllers.js        # Global error handling middleware
│   ├── handlerFactory.js          # Reusable generic CRUD controller factory
│   ├── serviceController.js       # Business services CRUD & activation
│   ├── userController.js          # User profile operations
│   └── waitlistController.js     # Waitlist registration & retrieval
├── docs/                          # OpenAPI documentation & specifications
│   ├── api-design.md
│   ├── business-rules.md
│   ├── data-model.md
│   ├── openapi.yaml               # OpenAPI 3.0 API specification
│   └── permissions.md
├── models/                        # Mongoose data models & schemas
│   ├── bookingModel.js
│   ├── businessModel.js
│   ├── serviceModel.js
│   ├── userModel.js
│   └── waitlistModel.js
├── routes/                        # Express API route definitions
│   ├── bookingRoutes.js
│   ├── businessRoutes.js
│   ├── serviceRoutes.js
│   ├── userRoutes.js
│   └── waitlistRoutes.js
├── src/
│   ├── config/                    # Configuration (e.g. Redis connection factory)
│   │   └── redis.js
│   ├── queues/                    # BullMQ queue instantiations & job producers
│   │   ├── bookingJobs.js
│   │   ├── bookingQueue.js
│   │   ├── emailJobs.js
│   │   └── emailQueue.js
│   ├── services/                  # Core domain business workflows
│   │   ├── bookingService.js
│   │   ├── emailService.js
│   │   └── waitlistService.js
│   └── workers/                   # BullMQ standalone worker consumers
│       ├── bookingWorker.js
│       └── emailWorker.js
├── tests/                         # Automated test suite (Jest & Supertest)
│   ├── api/                       # API integration test specs
│   ├── unit/                      # Unit test specs
│   └── jest.config.js             # Jest test configuration
└── utils/                         # Reusable helpers & utilities
    ├── APIFeatures.js             # Query builder (filtering, sorting, pagination)
    ├── appError.js                # Custom operational error wrapper
    ├── availability.js            # Slot overlap & working hour validation logic
    ├── catchAsynch.js             # Async error boundary wrapper
    └── email.js                   # Nodemailer SMTP transporter wrapper
```

---

## 🗄️ Domain Model (ERD)

```mermaid
erDiagram
    USER ||--o{ BUSINESS : "owns"
    BUSINESS ||--o{ SERVICE : "offers"
    USER ||--o{ BOOKING : "creates (customer)"
    BUSINESS ||--o{ BOOKING : "receives"
    SERVICE ||--o{ BOOKING : "booked_for"
    USER ||--o{ WAITLIST : "joins (customer)"
    BUSINESS ||--o{ WAITLIST : "contains"
    SERVICE ||--o{ WAITLIST : "targets"
    BOOKING o|--o| WAITLIST : "linked_to"

    USER {
        ObjectId _id PK
        string name
        string email
        string password
        string role "customer | owner | admin"
    }

    BUSINESS {
        ObjectId _id PK
        ObjectId owner FK
        string name
        boolean isActive
        array workingDays "['Monday', 'Tuesday', ...]"
        string openingTime "HH:mm"
        string closingTime "HH:mm"
    }

    SERVICE {
        ObjectId _id PK
        ObjectId business FK
        string name
        number duration "minutes (min 30)"
        number price
        boolean isActive
    }

    BOOKING {
        ObjectId _id PK
        ObjectId customer FK
        ObjectId business FK
        ObjectId service FK
        datetime startTime "UTC"
        datetime endTime "UTC"
        string status "pending | confirmed | rejected | cancelled | completed"
    }

    WAITLIST {
        ObjectId _id PK
        ObjectId customer FK
        ObjectId business FK
        ObjectId service FK
        datetime requestedStartTime "UTC"
        string status "waiting | booked | cancelled"
        ObjectId booking FK "references Booking"
    }
```

---

## 📜 Core Business Rules

### 🏢 Business & Service Rules

1. A business belongs exclusively to an authenticated `owner`.
2. A service belongs to one business; service names must be unique within the same business.
3. Services cannot be created under inactive businesses.
4. Deactivating a business cascades deactivation to all its services. Reactivating it restores those services.
5. Customers can only discover and book active businesses and active services.

### ⏱️ Time & Availability Rules

1. All booking timestamps are stored, parsed, and verified in **UTC**.
2. Service durations must be in multiples of 30 minutes (minimum 30 minutes).
3. Availability logic evaluates **interval overlap** (`startTime` to `endTime`), not merely start-time matching.
4. Active bookings (`pending`, `confirmed`) block slot availability. Inactive bookings (`cancelled`, `rejected`) free up availability.

### 📋 Booking Lifecycle Rules

1. New customer bookings are initialized with `pending` status.
2. Only the owner of the respective business can confirm, reject, or complete a booking.
3. Customers can cancel their own bookings; owners can cancel bookings for their business.
4. Strict state validation prevents illegal status transitions.

### ⏳ Waitlist Automation Rules

1. When a requested slot is occupied, customers can join the waitlist for that exact service and start time.
2. Duplicate active waitlist entries for the same customer, service, and start time are prevented.
3. When a booking is cancelled or rejected, a background job is enqueued to process waitlisted entries for that slot in **FIFO** order (oldest entry first).
4. If the candidate remains eligible and the slot is open, a `pending` booking is created, the waitlist entry is marked `booked`, and an email notification is sent.

---

## 🔄 Key Workflows & Sequence Diagrams

### 1. Synchronous Customer Booking Flow

```mermaid
sequenceDiagram
    autonumber
    actor Customer
    participant API as Express API (/api/v1/bookings)
    participant Service as Booking Service
    participant DB as MongoDB

    Customer->>API: POST /api/v1/bookings (serviceId, startTime)
    API->>API: Authenticate JWT & verify role
    API->>Service: Validate request
    Service->>DB: Fetch Service and parent Business
    DB-->>Service: Service & Business details
    Service->>Service: Check active status & working hours (UTC)
    Service->>DB: Query overlapping [pending, confirmed] bookings
    DB-->>Service: Overlapping records
    alt Slot is Available
        Service->>DB: Insert new Booking (status: "pending")
        DB-->>Service: Persisted booking document
        Service-->>API: Booking created successfully
        API-->>Customer: 201 Created (Booking details)
    else Slot is Occupied
        Service-->>API: Slot conflict error
        API-->>Customer: 409 Conflict (Slot occupied - Suggest Waitlist)
    end
```

---

### 2. Asynchronous Waitlist Processing Flow

#### A. Logic Flowchart

```mermaid
flowchart TD
    A[Booking Cancelled or Rejected] --> B[Enqueue 'process-waitlist' job to bookingQueue]
    B --> C[Redis stores job state]
    C --> D[Booking Worker consumes job concurrency: 1]
    D --> E[Query oldest 'waiting' entry for business & start time FIFO]
    E --> F[Start MongoDB Session & Transaction]
    F --> G[Re-verify service & business active state and slot availability]
    G --> H{Slot available & candidate eligible?}
    H -- Yes --> I[Create pending Booking]
    I --> J[Update Waitlist entry: status = 'booked', booking = bookingId]
    J --> K[Commit Transaction]
    K --> L[Enqueue 'booking-confirmation' job to emailQueue]
    L --> M[Email Worker consumes job concurrency: 5]
    M --> N[Send confirmation email via Nodemailer / SMTP]
    H -- No: Slot re-occupied (409) --> O[Leave entry as 'waiting']
    H -- No: Inactive / Not Found (403/404) --> P[Update Waitlist entry: status = 'cancelled']
```

#### B. Sequence Diagram

```mermaid
sequenceDiagram
    autonumber
    actor Actor as Customer / Owner
    participant API as Express API (/api/v1/bookings)
    participant DB as MongoDB
    participant BQueue as BullMQ: bookingQueue (Redis)
    participant BWorker as Booking Worker Process
    participant EQueue as BullMQ: emailQueue (Redis)
    participant EWorker as Email Worker Process
    participant SMTP as SMTP Server (Nodemailer)

    Actor->>API: PATCH /api/v1/bookings/:id/cancel (or /reject)
    API->>DB: Update Booking status to 'cancelled'
    DB-->>API: Booking updated
    API->>BQueue: enqueueWaitlistProcessing(booking) -> 'process-waitlist'
    BQueue-->>API: Job enqueued (jobId: waitlist-business-startTime)
    API-->>Actor: 200 OK (Booking cancelled / rejected)

    Note over BQueue,BWorker: Asynchronous Background Job (Concurrency: 1)
    BWorker->>BQueue: Fetch next 'process-waitlist' job
    BWorker->>DB: Query waiting entries (FIFO: createdAt ASC)
    DB-->>BWorker: Candidate waitlist entry

    alt Candidate found & slot is free
        BWorker->>DB: [Transaction] Create pending Booking
        BWorker->>DB: [Transaction] Update Waitlist (status: 'booked', booking: bookingId)
        DB-->>BWorker: Transaction committed
        BWorker->>EQueue: enqueueBookingConfirmationEmail(createdBooking)
        BWorker-->>BQueue: Job completed successfully

        Note over EQueue,EWorker: Asynchronous Email Worker (Concurrency: 5)
        EWorker->>EQueue: Fetch 'booking-confirmation' job
        EWorker->>SMTP: Send booking confirmation email to customer
        SMTP-->>EWorker: Email delivered
        EWorker-->>EQueue: Email job completed
    else Slot re-occupied (409 Conflict)
        BWorker->>DB: Keep entry status as 'waiting'
        BWorker-->>BQueue: Job completed
    else Service / Business deactivated (403/404)
        BWorker->>DB: Update entry status to 'cancelled'
        BWorker-->>BQueue: Job completed
    end
```

---

## 📡 API Documentation & Route Inventory

Live Swagger documentation is accessible at:
👉 **`http://localhost:3000/api/v1/docs`**

Base URL: `/api/v1`

### 👤 Authentication & User Routes (`/users`)

| Method  | Endpoint                              | Access        | Description                                |
| ------- | ------------------------------------- | ------------- | ------------------------------------------ |
| `POST`  | `/api/v1/users`                       | Public        | Register a new user (`customer` / `owner`) |
| `POST`  | `/api/v1/users/login`                 | Public        | Authenticate user & return JWT             |
| `PATCH` | `/api/v1/users/logout`                | Authenticated | Invalidate session / logout                |
| `POST`  | `/api/v1/users/forgot-password`       | Public        | Request password reset token via email     |
| `PATCH` | `/api/v1/users/reset-password/:token` | Public        | Reset password using email token           |
| `PATCH` | `/api/v1/users/update-password`       | Authenticated | Update current password                    |
| `GET`   | `/api/v1/users/me`                    | Authenticated | Retrieve current user profile              |
| `GET`   | `/api/v1/users/:id`                   | `admin`       | Get specific user by ID                    |

### 🏢 Business Routes (`/businesses`)

| Method  | Endpoint                            | Access              | Description                               |
| ------- | ----------------------------------- | ------------------- | ----------------------------------------- |
| `POST`  | `/api/v1/businesses`                | `owner`             | Register a new business                   |
| `GET`   | `/api/v1/businesses`                | `customer`, `admin` | Browse active businesses                  |
| `GET`   | `/api/v1/businesses/mine`           | `owner`             | View all businesses owned by current user |
| `GET`   | `/api/v1/businesses/mine/:id`       | `owner`             | Get details of owned business             |
| `GET`   | `/api/v1/businesses/:id`            | `customer`, `admin` | View public business details              |
| `PATCH` | `/api/v1/businesses/:id`            | `owner`             | Update business profile / working hours   |
| `PATCH` | `/api/v1/businesses/:id/activate`   | `owner`             | Activate business & its services          |
| `PATCH` | `/api/v1/businesses/:id/deactivate` | `owner`             | Deactivate business & cascade to services |

### ✂️ Service Routes (`/services`)

| Method  | Endpoint                          | Access              | Description                               |
| ------- | --------------------------------- | ------------------- | ----------------------------------------- |
| `POST`  | `/api/v1/services`                | `owner`             | Create a new service under owned business |
| `GET`   | `/api/v1/services`                | `customer`, `admin` | Browse all active services                |
| `GET`   | `/api/v1/services/mine`           | `owner`             | Get all services across owned businesses  |
| `GET`   | `/api/v1/services/mine/:id`       | `owner`             | Get single owned service                  |
| `GET`   | `/api/v1/services/:id`            | `customer`, `admin` | View service details                      |
| `PATCH` | `/api/v1/services/:id`            | `owner`             | Update service pricing or duration        |
| `PATCH` | `/api/v1/services/:id/activate`   | `owner`             | Activate service                          |
| `PATCH` | `/api/v1/services/:id/deactivate` | `owner`             | Deactivate service                        |

### 📅 Booking Routes (`/bookings`)

| Method  | Endpoint                                   | Access              | Description                                      |
| ------- | ------------------------------------------ | ------------------- | ------------------------------------------------ |
| `POST`  | `/api/v1/bookings`                         | `customer`          | Create a new pending booking                     |
| `GET`   | `/api/v1/bookings`                         | `customer`, `admin` | View booking history                             |
| `GET`   | `/api/v1/bookings/mine`                    | `owner`             | View all bookings across owned businesses        |
| `GET`   | `/api/v1/bookings/mine/:id`                | `owner`             | View specific booking for owned business         |
| `GET`   | `/api/v1/bookings/availability/:serviceId` | Public              | Check available slots for a service              |
| `GET`   | `/api/v1/bookings/:id`                     | `customer`, `admin` | View specific booking details                    |
| `PATCH` | `/api/v1/bookings/:id/cancel`              | `customer`, `owner` | Cancel booking (triggers waitlist job)           |
| `PATCH` | `/api/v1/bookings/:id/confirm`             | `owner`             | Confirm a pending booking                        |
| `PATCH` | `/api/v1/bookings/:id/reject`              | `owner`             | Reject a pending booking (triggers waitlist job) |
| `PATCH` | `/api/v1/bookings/:id/complete`            | `owner`             | Mark a confirmed booking as completed            |

### ⏳ Waitlist Routes (`/waitlist`)

| Method  | Endpoint                     | Access     | Description                                 |
| ------- | ---------------------------- | ---------- | ------------------------------------------- |
| `POST`  | `/api/v1/waitlist`           | `customer` | Join waitlist for an occupied slot          |
| `GET`   | `/api/v1/waitlist`           | `customer` | View customer's active waitlist entries     |
| `GET`   | `/api/v1/waitlist/:business` | `owner`    | View waitlist entries for an owned business |
| `PATCH` | `/api/v1/waitlist/:id`       | `customer` | Cancel a waitlist entry                     |

---

## ⚙️ Environment Variables

Create a `.env` file in the project root with the following configuration:

```dotenv
# Application Environment
NODE_ENV=development
PORT=3000

# MongoDB Configuration
DATABASE=mongodb://localhost:27017/slotwise
DATABASE_PASSWORD=

# JWT Authentication
JWT_SECRET=your_super_secret_jwt_key_at_least_32_characters_long
JWT_EXPIRES_IN=90d

# Redis Configuration (BullMQ Queues)
REDIS_HOST=127.0.0.1
REDIS_PORT=6379
REDIS_PASSWORD=
REDIS_TLS=false

# Nodemailer / SMTP Configuration
EMAIL_HOST=sandbox.smtp.mailtrap.io
EMAIL_PORT=2525
EMAIL_USERNAME=your_mailtrap_username
EMAIL_PASSWORD=your_mailtrap_password
EMAIL_FROM="SlotWise Support <support@slotwise.com>"
```

---

## 💻 Local Setup & Installation

### Prerequisites

- [Node.js](https://nodejs.org/) (v18.x or higher)
- [MongoDB](https://www.mongodb.com/) (Local instance or MongoDB Atlas)
- [Redis](https://redis.io/) (Local instance or Redis Cloud)

### Step 1: Clone Repository

```bash
git clone https://github.com/your-username/SlotWise.git
cd SlotWise
```

### Step 2: Install Dependencies

```bash
npm install
```

### Step 3: Configure Environment

```bash
cp .env.example .env
# Edit .env with your MongoDB, Redis, and SMTP credentials
```

---

## 🏃 Running the Application

### Option A: Run All Processes Concurrently (Recommended for Dev)

Starts API server, booking worker, and email worker simultaneously:

```bash
npm run start:all
```

### Option B: Run Processes Independently

Open separate terminal windows for each process:

```bash
# Terminal 1: REST API Server
npm run dev

# Terminal 2: BullMQ Booking & Waitlist Worker
npm run worker:booking

# Terminal 3: BullMQ Email Notification Worker
npm run worker:email
```

---

## 🧪 Testing Suite

SlotWise includes comprehensive unit and integration tests powered by **Jest** and **Supertest**:

```bash
# Run all tests
npm test

# Run tests in watch mode
npm run test:watch

# Run unit tests only
npm run test:unit

# Run tests with detailed test report
npm run test:details

# Run tests and generate code coverage report
npm run test:coverage
```

---

## 🔒 Security & Reliability

- **Stateless JWT Security**: Passwords hashed with `bcrypt` (cost factor 12); tokens verified on protected routes.
- **Role Guards (RBAC)**: Centralized authorization middleware restricting actions by role (`customer`, `owner`, `admin`).
- **Resource Ownership Validation**: Strict controller-level checks ensuring business owners can only mutate their own businesses/services.
- **Interval Overlap Verification**: Prevents double-booking via robust UTC interval boundary math.
- **At-Least-Once Delivery Resilience**: Idempotent background job consumers resilient to retries and race conditions.

---

## 🔮 Scope & Future Roadmap

- [ ] **Transactional Outbox Pattern**: Implement outbox table to guarantee atomic DB write + Redis job dispatch.
- [ ] **Pending Booking Auto-Expiration**: Add scheduled BullMQ delayed jobs to expire unconfirmed bookings.
- [ ] **Admin Analytics Dashboard**: Metrics for booking conversion rates, average waitlist clearing times, and business revenues.
- [ ] **WebSocket Notifications**: Push instant real-time notifications to customers when waitlist slots open up.

---

## 📄 License & Author

Developed with ❤️ by **Omnia Mahmoud**.  
Licensed under the [ISC License](LICENSE).
