# Washworks

## Carpet orders and pricing

The Carpet Cleaning workspace currently supports branch-specific rate rules by
carpet category and cleaning method, per-carpet minimums, flat-rate treatments
and handling charges, plus transport and minimum-order charges. Staff can
register orders for existing or new customers, enter carpet dimensions in
metres or feet, and review the calculated estimate before saving. Convex
validates prices server-side and snapshots them on each order, so later rate
changes do not alter existing quotes. Orders receive a `CPO-` number and every
carpet receives its own `CAR-` tracking number.

For an existing business, assign the new Carpet Cleaning permissions to the
appropriate staff roles in Settings before those staff use the module.

Each carpet can be printed as a QR label from its order details. Scanning the
label opens the order's tracking lookup in the signed-in carpet workspace.

The Processing tab supports branch-configurable stages, per-carpet stage
history, before/after photo uploads, and recorded quality checks for
cleanliness, stains, dryness, odor and edges. A failed check requires a note and
returns the carpet to an earlier stage; passing all checks moves it to Ready.
Inspection photos are stored in Convex and served through an access-checked
route, so signed-in staff must have carpet-view access for that branch.

Staff with quote permissions can create a seven-day, single-use customer
approval link and share it manually. Customers can approve or decline without
creating an account; outbound email and SMS delivery are not configured.

The Logistics workspace has a branch dispatch board for route runs, driver and
business-fleet assignment, and a mobile-friendly driver view. Drivers record
pickup counts and must attach at least one private photo before completing a
pickup. Vehicle maintenance and service records are retained per fleet
vehicle. Delivery stops can only be scheduled and completed when all tracked
carpets have passed quality control.

Completing a pickup or delivery records the driver's action only and creates a
seven-day customer confirmation link that staff or the driver must share
manually. Customers can confirm the pickup handoff or delivery receipt, or
report an issue, without signing in. The linked receipt can be printed. A
manager can close an unconfirmed stop only with a reason; the override is
written to the audit log. No SMS, OTP, email delivery, GPS tracking, or route
optimization is configured.

For an existing business, assign the new `carpets.process`, `carpets.inspect`,
`carpets.quotes`, `carpets.configure`, `carpets.dispatch`, `carpets.drive` and
`carpets.deliveryOverride` permissions to the appropriate limited staff roles
in Settings. Assign drivers the `carpets.drive` permission and a branch.

## POS and billing

POS & Billing supports branch-scoped services, packages and products for car
wash, carpet cleaning and general sales. Checkout snapshots item prices, tax,
discounts and customer details into numbered invoices; it supports drafts,
split and partial payments, authorised credit, outstanding balances, refunds,
credit notes, invoice cancellation, and A4/80mm print layouts. Cashier shifts
track opening float, cash and non-cash tenders, refunds and counted cash;
closing a shift submits it for a different manager to approve or reject.

Existing car-wash jobs retain their current payment and receipt flow. General
POS invoices are separate records and do not rewrite historical wash jobs or
carpet orders.

Cashier roles need `pos.view`, `pos.checkout` and `billing.shifts`. Give
catalog, discounts, credit, refunds, shift approval and billing settings only
to roles that should hold those permissions. For system roles already seeded
in a deployment, run the `migrations:addBillingPermissions` internal mutation
once from the Convex dashboard against that deployment. It adds current default
permissions without removing any existing grants.

Manual M-Pesa reference entry is available. Daraja STK Push is implemented but
requires server-side Convex environment variables before it can send a prompt:
`MPESA_ENVIRONMENT` (`sandbox` or `production`), `MPESA_CONSUMER_KEY`,
`MPESA_CONSUMER_SECRET`, `MPESA_SHORTCODE`, `MPESA_PASSKEY`,
`MPESA_CALLBACK_URL` and a long random `MPESA_CALLBACK_SECRET`. Set the
callback URL to `https://<your-deployment>.convex.site/mpesa/stk-callback`;
the callback secret is appended automatically. Keep these values in Convex
environment configuration, never in `VITE_*` variables or the browser. The
callback is checked against the matching pending request and a Daraja STK
status query before a payment is posted. Production transactions should first
be verified using Safaricom sandbox credentials.

Paystack hosted checkout can be enabled alongside the other billing payment
methods. Cashiers can add Paystack as a checkout tender or start it from an
invoice; a customer email and an open cashier shift are required. The invoice is
updated only after the backend verifies the transaction reference, amount and
currency with Paystack.

Configure `PAYSTACK_SECRET_KEY` using a Paystack test key first, and set
`PAYSTACK_RETURN_URL` to the HTTPS application URL ending in
`/paystack-return`. Configure `PAYSTACK_WEBHOOK_SECRET` with the webhook signing
secret from Paystack, then set the Paystack webhook URL to
`https://<your-deployment>.convex.site/paystack/webhook` and subscribe to
`charge.success`. The webhook is signature-checked and triggers server-side
transaction verification; the browser callback alone cannot mark an invoice as
paid. These values belong in Convex environment configuration, never in
`VITE_*` variables or billing settings. Enable Paystack under **Billing
settings** after configuring it. Paystack uses the business currency (KES is
supported); unavailable currencies are rejected before checkout.

## Inventory

Inventory is branch-scoped and includes products with SKU/barcodes, reorder
thresholds, auditable stock adjustments, supplier records, purchase orders with
partial receiving, low-stock alerts and a recent stock-movement ledger. Link an
inventory item to a POS product to deduct its stock when a non-draft invoice is
created or a draft is issued. Unlinked POS products remain untracked. Refunds
do not automatically return stock; record a stock adjustment after confirming
that returned goods are saleable.

Consumption rules can deduct supplies when a wash job first enters Washing or
when a carpet reaches the configured processing stage. A shortage blocks the
POS invoice or workflow transition; receive or adjust stock before retrying.
Use `inventory.view`, `inventory.manage`, `inventory.receive` and
`inventory.adjust` to grant the appropriate access. The Inventory Manager role
has all four permissions by default. On deployments with existing system
roles, run `migrations:addInventoryPermissions` once from the Convex dashboard;
the migration adds default Inventory permissions without removing custom role
grants.

## Finance

Finance provides branch-scoped expense and supplier-bill submissions, approvals
by a different employee, partial bill payments, a cash-basis ledger and reports,
open customer/vendor balances, carpet-order receipts and manual statement
reconciliation. POS payments/refunds and car-wash receipts/reversals are read
from their original records; cashier closeouts continue to use POS shift
approval. Carpet receipts are available only after the customer approves the
quote. Finance permissions are `finance.view`, `finance.manage`,
`finance.approve`, `finance.transact` and `finance.reconcile`; the Finance
Manager system role has these permissions and cashier closeout approval by
default. Existing deployments should run `migrations:addFinancePermissions`
once from the Convex dashboard to update system roles and add Finance Manager.

The P&L and cash-flow reports recognize receipts and payments on their posting
dates; open receivables and payables are shown separately. Bank statements are
reconciled manually by matching ledger entries against the entered opening and
closing balances. A non-zero variance requires an explanation before completion.

## Reports

Reports are branch-scoped and support date ranges up to one year. They include
daily car-wash throughput, waiting-time and delayed-job indicators, repeat
customer activity, staff wash and carpet-stage productivity, and stock movement
summaries. Revenue, refunds, expenses and net profit are shown only to staff who
also have `finance.view`; other report viewers do not receive financial totals.
Use the CSV or Excel XML export for spreadsheet analysis, or print/save the
report as PDF. Existing system roles can receive `reports.view` by running
`migrations:addReportsPermissions` once from the Convex dashboard.

## Notifications

Notifications supports consent-gated manual messages and automatic updates for
shared carpet quotes, carpet stage changes, pickup/delivery confirmations and
vehicles that pass car-wash inspection. Staff can edit branch-specific SMS,
WhatsApp and email templates, review message history, and retry eligible
failures. Only active customers with recorded consent for their current
preferred channel can be messaged; changing that preference clears consent.
Grant `notifications.view`, `notifications.send` and `notifications.manage` only
to the roles that need those capabilities. Existing system roles can receive
their defaults by running `migrations:addNotificationPermissions` once from the
Convex dashboard.

Configure these values in Convex environment settings (never in `VITE_*`
variables):

- `NOTIFICATIONS_APP_URL`: the public HTTPS application origin used to build
  quote and pickup/delivery confirmation links.
- `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_SMS_FROM` and
  `TWILIO_WHATSAPP_FROM`: Twilio credentials and sender addresses.
- `TWILIO_STATUS_CALLBACK_URL`: the exact HTTPS endpoint
  `https://<your-deployment>.convex.site/notifications/twilio-status`. Set this
  as the Twilio status callback URL; the callback validates Twilio's signature.
- `RESEND_API_KEY` and `RESEND_FROM_EMAIL`: Resend credentials and a verified
  sender address.

Twilio reports delivery status for SMS and WhatsApp. For WhatsApp messages
outside Twilio's allowed customer-service window, configure an approved
WhatsApp template and enter its Content SID in that branch's template. Email
status records that Resend accepted the message; it does not verify inbox
delivery. If provider credentials are absent or a link cannot be built, the
message history records the failure instead of silently reporting success.

## Run with Docker

The production image runs the TanStack Start server on Node.js and uses Nginx
for static assets and as a reverse proxy for server-rendered pages and auth
routes.

1. Copy `.env.docker.example` to `.env.docker`:

   ```powershell
   Copy-Item .env.docker.example .env.docker
   ```

2. Set the Convex cloud URLs and Hercules OIDC authority/client ID. Set
   `HERCULES_AUTH_COOKIE_PASSWORD` to a stable random secret of at least 32
   characters. Generate one locally with:

   ```powershell
   node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
   ```

   Keep `.env.docker` private; it is excluded from Docker build contexts and
   ignored by Git.

3. Register `http://localhost:8080/auth/callback` as an allowed callback URL
   with the OIDC provider for local Docker use.
4. Build and start the containers:

   ```sh
   docker compose --env-file .env.docker up --build
   ```

5. Open <http://localhost:8080/> (or the port configured by `HTTP_PORT`).

Vite embeds `VITE_CONVEX_URL` and `VITE_CONVEX_SITE_URL` in the build. Changing
either value requires rebuilding the image. For a public deployment, set
`HERCULES_AUTH_REDIRECT_URI` to the public HTTPS callback URL and register that
exact URL with the OIDC provider.

Stop the containers with:

```sh
docker compose --env-file .env.docker down
```
