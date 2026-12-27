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
Pickup/delivery dispatch and customer delivery confirmation remain future work.

For an existing business, assign the new `carpets.process`, `carpets.inspect`,
`carpets.quotes` and `carpets.configure` permissions to the appropriate limited
staff roles in Settings.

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
