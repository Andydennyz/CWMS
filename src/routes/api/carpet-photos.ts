import { getIdTokenAction } from "@usehercules/auth-tanstack";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/carpet-photos")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const photoId = new URL(request.url).searchParams.get("photoId");
        if (!photoId) return new Response("Photo not found", { status: 404 });
        const token = await getIdTokenAction();
        if (!token) return new Response("Sign in required", { status: 401 });
        const siteUrl = import.meta.env.VITE_CONVEX_SITE_URL;
        if (!siteUrl) {
          throw new Error("VITE_CONVEX_SITE_URL is not set.");
        }
        const photoUrl = new URL("/carpet-photo", siteUrl);
        photoUrl.searchParams.set("photoId", photoId);
        const upstream = await fetch(photoUrl, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!upstream.ok) {
          const status =
            upstream.status === 401 || upstream.status === 404
              ? upstream.status
              : 502;
          return new Response("Inspection photo unavailable", {
            status,
            headers: { "Cache-Control": "private, no-store" },
          });
        }
        const headers = new Headers({
          "Cache-Control": "private, no-store",
          "Content-Type":
            upstream.headers.get("content-type") ?? "application/octet-stream",
          "X-Content-Type-Options": "nosniff",
        });
        return new Response(upstream.body, { headers });
      },
    },
  },
});
