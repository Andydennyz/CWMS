<div align="center">

# 🚗 Car Wash & Carpet Cleaning Management System

### A Full-Stack Business Management Platform for Modern Cleaning Operations

**Manage operations. Track inventory. Process payments. Coordinate deliveries. Control your business — all from one platform.**

<br/>

[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=black)](https://react.dev/)
[![Convex](https://img.shields.io/badge/Backend-Convex-EE342F?style=for-the-badge&logo=convex&logoColor=white)](https://convex.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)

<br/>

[![GitHub Repo](https://img.shields.io/badge/GitHub-Repository-181717?style=for-the-badge&logo=github)](https://github.com/Andydennyz/Car_wash_management_System)
[![License](https://img.shields.io/badge/License-See_Repository-lightgrey?style=for-the-badge)](LICENSE)

<br/>

</div>

---

## 📸 Overview

Car Wash & Carpet Cleaning Management System (CWMS) is a comprehensive business management platform designed to digitize and streamline the daily operations of car wash businesses and professional carpet cleaning services.

Rather than treating a car wash as a simple point-of-sale operation, CWMS approaches it as a complete business ecosystem.

It brings together customer management, service operations, employee management, inventory, billing, financial tracking, logistics, payment processing, and business analytics into one centralized platform.

The system is designed around real-world operational workflows, from customer check-in and service assignment to payment verification, quality control, and final customer release.

---

## ✨ Core Features

<table>
<tr>
<td width="50%">

### 🚘 Car Wash Operations

- Vehicle registration and check-in
- Service selection and pricing
- Wash bay management
- Vehicle inspection workflows
- Job status tracking
- Employee assignment
- Service completion verification
- Vehicle release management

</td>
<td width="50%">

### 🧼 Carpet Cleaning Management

- Carpet registration and identification
- QR-based carpet tracking
- Carpet measurements and pricing
- Square-metre calculations
- Processing stage management
- Cleaning progress tracking
- Quality control inspections
- Customer collection and delivery

</td>
</tr>

<tr>
<td>

### 👥 Customer Management

- Customer registration
- Contact information management
- Customer service history
- Vehicle and carpet records
- Transaction history
- Customer communication
- Customer-specific service records

</td>
<td>

### 💳 Point of Sale & Billing

- Integrated POS
- Service invoicing
- Multiple payment methods
- Split payments
- Outstanding balance tracking
- Payment verification
- Transaction references
- Invoice status management

</td>
</tr>

<tr>
<td>

### 📦 Inventory Management

- Inventory item management
- Stock monitoring
- Inventory tracking
- Stock movement visibility
- Operational resource management

</td>
<td>

### 🚚 Logistics & Delivery

- Pickup coordination
- Delivery management
- Collection tracking
- Pickup and delivery confirmation
- Customer delivery information
- Proof-of-delivery workflows

</td>
</tr>

<tr>
<td>

### 👨‍💼 Staff & Administration

- Employee management
- Role-based access control
- Permission-based operations
- Branch assignments
- Staff commissions
- Cashier shift management

</td>
<td>

### 📊 Financial Management & Analytics

- Revenue monitoring
- Transaction tracking
- Financial summaries
- Service performance
- Operational dashboards
- Business reporting
- Branch-level visibility

</td>
</tr>
</table>

### Workspace Subscription

New workspaces include a 14-day trial. After the trial, a KSh 400 payment
provides 30 days of access. Workspaces are suspended when a trial or paid period
expires; a confirmed M-Pesa payment or platform-admin payment confirmation
reactivates eligible workspaces. Platform admins can also grant a manual
extension.

---

## 🔄 Operational Workflows

CWMS is built around actual business processes rather than isolated CRUD operations.

### 🚘 Vehicle Washing Workflow

```mermaid
flowchart TD
    A[Customer Arrival] --> B[Customer & Vehicle Registration]
    B --> C[Service Selection]
    C --> D[Job Creation]
    D --> E[Wash Bay Assignment]
    E --> F[Vehicle Inspection]
    F --> G[Washing Process]
    G --> H[Service Completion]
    H --> I[Payment Processing]
    I --> J{Payment Verified?}
    J -->|No| K[Pending Payment]
    K --> I
    J -->|Yes| L[Vehicle Release]
    L --> M[Transaction Completed]
```

### 🧼 Carpet Cleaning Workflow

```mermaid
flowchart TD
    A[Carpet Collection] --> B[Customer & Carpet Registration]
    B --> C[Measurement & Pricing]
    C --> D[QR Identification]
    D --> E[Job Creation]
    E --> F[Cleaning Process]
    F --> G[Processing Stages]
    G --> H[Quality Control]
    H --> I{Inspection Passed?}
    I -->|No| F
    I -->|Yes| J[Ready for Collection]
    J --> K[Payment Verification]
    K --> L[Pickup or Delivery]
    L --> M[Confirmation]
    M --> N[Job Completed]
```

---

## 💰 Payment Integrations

CWMS incorporates payment processing capabilities to support modern business transactions.

| Integration | Purpose |
|---|---|
| 🇰🇪 M-Pesa Daraja API | Mobile money payments and STK Push |
| 💳 Paystack | Online payment processing |
| 🧾 Internal Billing | Invoice generation and payment tracking |

### M-Pesa

The system integrates with Safaricom's Daraja API to support:

- STK Push payment requests.
- Payment status verification.
- Callback processing.
- Transaction reference tracking.
- Payment reconciliation.

### Paystack

Paystack integration supports:

- Online payment processing.
- Webhook-based payment notifications.
- Signature verification.
- Payment settlement verification.
- Duplicate transaction protection.

Payment callbacks and webhooks are handled through backend endpoints rather than relying solely on frontend payment responses.

---

## 🔐 Security & Access Control

Security is an important part of the system architecture.

CWMS incorporates several backend-level controls:

- Role-based access control (RBAC).
- Permission-based authorization.
- Branch-level data scoping.
- Active employment verification.
- Authenticated backend operations.
- Payment webhook signature verification.
- Protected payment callbacks.
- Private photo and proof access.
- Secure response headers.

Authorization is enforced within backend operations, helping prevent unauthorized access to business resources.

---

## 🏗️ System Architecture

CWMS follows a modern full-stack architecture with a React frontend and a Convex-powered backend.

```mermaid
flowchart TB
    U[Users & Staff] --> FE[React 19 Frontend]

    FE --> AUTH[Authentication]
    FE --> API[Convex Backend]

    API --> DB[(Convex Database)]
    API --> RBAC[Access Control & Permissions]
    API --> BILL[Billing & Financial Logic]
    API --> OPS[Car Wash & Carpet Operations]
    API --> INV[Inventory & Logistics]

    BILL --> MPESA[M-Pesa Daraja]
    BILL --> PAYSTACK[Paystack]

    API --> SMS[Twilio Notifications]

    FE --> UI[Tailwind CSS & UI Components]
```

### Architecture Highlights

| Layer | Technology | Responsibility |
|---|---|---|
| Frontend | React 19 | User interface |
| Language | TypeScript | Application type safety |
| Routing | TanStack Router | Application navigation |
| Application Framework | TanStack Start | Application structure |
| Backend | Convex | Backend functions and data |
| Authentication | Hercules OIDC | Identity and authentication |
| Styling | Tailwind CSS 4 | UI styling |
| UI Components | Shadcn / Base UI | Interface components |
| Charts | Recharts | Data visualization |
| Validation | Zod | Data validation |
| Forms | React Hook Form | Form management |
| Testing | Vitest | Automated testing |
| Deployment | Cloudflare / Wrangler | Application deployment |
| Containerization | Docker | Containerized deployment |
| Web Server | Nginx | Web serving and reverse proxy configuration |

---

## 🛠️ Technology Stack

<div align="center">

### Frontend

<a href="https://react.dev/"><img src="https://skillicons.dev/icons?i=react" width="48" alt="React"/></a>
<a href="https://www.typescriptlang.org/"><img src="https://skillicons.dev/icons?i=ts" width="48" alt="TypeScript"/></a>
<a href="https://tailwindcss.com/"><img src="https://skillicons.dev/icons?i=tailwind" width="48" alt="Tailwind CSS"/></a>
<a href="https://vite.dev/"><img src="https://skillicons.dev/icons?i=vite" width="48" alt="Vite"/></a>

### Backend & Infrastructure

<a href="https://convex.dev/"><img src="https://img.shields.io/badge/Convex-EE342F?style=for-the-badge&logo=convex&logoColor=white" height="35" alt="Convex"/></a>
<a href="https://www.cloudflare.com/"><img src="https://skillicons.dev/icons?i=cloudflare" width="48" alt="Cloudflare"/></a>
<a href="https://www.docker.com/"><img src="https://skillicons.dev/icons?i=docker" width="48" alt="Docker"/></a>
<a href="https://nginx.org/"><img src="https://skillicons.dev/icons?i=nginx" width="48" alt="Nginx"/></a>

### Development & Testing

<a href="https://git-scm.com/"><img src="https://skillicons.dev/icons?i=git" width="48" alt="Git"/></a>
<a href="https://github.com/"><img src="https://skillicons.dev/icons?i=github" width="48" alt="GitHub"/></a>
<a href="https://vitest.dev/"><img src="https://img.shields.io/badge/Vitest-6E9F18?style=for-the-badge&logo=vitest&logoColor=white" height="35" alt="Vitest"/></a>

</div>

---

## 📂 Project Structure

The project separates frontend application code from backend business logic.

```text
Car_wash_management_System/
│
├── convex/
│   ├── lib/
│   │   └── access.ts
│   ├── schema.ts
│   ├── http.ts
│   ├── mpesa.ts
│   ├── paystack.ts
│   └── ...
│
├── src/
│   ├── components/
│   ├── routes/
│   ├── ...
│
├── public/
│
├── Dockerfile
├── nginx.conf
├── package.json
├── vite.config.ts
└── README.md
```

*The structure above highlights key application areas; individual files and modules may evolve as development continues.*

---

## ⚙️ Getting Started

### Prerequisites

Ensure you have the following installed:

- Node.js
- npm
- Git
- A Convex account and configured project
- Required authentication and payment integration credentials

### 1. Clone the Repository

```bash
git clone https://github.com/Andydennyz/Car_wash_management_System.git
```

### 2. Navigate to the Project

```bash
cd Car_wash_management_System
```

### 3. Install Dependencies

```bash
npm install
```

### 4. Configure Environment Variables

Configure the application's required environment variables and integration credentials.

Depending on the enabled functionality, these include:

- Convex deployment configuration.
- Authentication provider configuration.
- M-Pesa Daraja credentials.
- Paystack API credentials.
- Twilio credentials and callback configuration.

**Important:** Keep private credentials in the appropriate environment or deployment secret manager. Never commit API keys, access tokens, or private credentials to Git.

### 5. Start the Development Environment

```bash
npm run dev
```

Follow the terminal output for the local development URL and any additional backend setup instructions.

### 6. Build for Production

```bash
npm run build
```

### 7. Run Tests

```bash
npm run test
```

---

## 🐳 Docker Deployment

CWMS includes Docker and Nginx deployment configuration for containerized application delivery.

Build the Docker image:

```bash
docker build -t cwms .
```

Run the container:

```bash
docker run -d \
  --name cwms \
  -p 8080:80 \
  cwms
```

Access the application through:

```text
http://localhost:8080
```

> Backend services, payment integrations, authentication, and required deployment secrets must also be configured independently. Running the frontend container alone does not provision the Convex backend.

---

## 🧪 Testing & Quality Assurance

The project uses Vitest for automated testing of important business operations.

Testing coverage includes areas such as:

- Billing calculations.
- Payment validation.
- Invoice balances.
- Split payments.
- Duplicate payment reference protection.
- Car wash job workflows.
- Vehicle release conditions.
- Wash bay occupancy.
- Carpet measurement calculations.
- Carpet processing stages.
- Quality control workflows.

The intention is to protect business-critical operations and maintain predictable application behavior as the system evolves.

---

## 🔮 Future Development

Potential areas for further expansion include:

- Advanced business intelligence and reporting.
- Automated recurring customer notifications.
- Enhanced inventory forecasting.
- Advanced multi-branch analytics.
- Customer self-service portal.
- Online service booking.
- Advanced delivery route coordination.
- Subscription-based SaaS management.
- More comprehensive financial reconciliation.
- Expanded integration ecosystem.

---

## 👨‍💻 Author

<div align="center">

### Andy Dennis

**Full-Stack Developer | System Architect | Network Engineer | Cybersecurity Enthusiast**

Building practical software solutions through engineering, automation, infrastructure, and continuous experimentation.

<br/>

[![GitHub](https://img.shields.io/badge/GitHub-Andydennyz-181717?style=for-the-badge&logo=github)](https://github.com/Andydennyz)

</div>

---

## 📜 License

Please refer to the repository's license file for licensing and usage terms.

---

<div align="center">

### Built with engineering, logic, and a passion for solving real-world problems. 🚀

**Car Wash Management System — CWMS**

⭐ If you find this project interesting, consider giving the repository a star!

</div>
