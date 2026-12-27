# Washworks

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
