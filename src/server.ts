import handler, { createServerEntry } from "@tanstack/react-start/server-entry";
import { withErrorPage } from "@/lib/start-error-page.ts";

// Render an HTML error page for browser requests while keeping JSON for fetches.
export default createServerEntry({
  async fetch(request, opts) {
    const response = await handler.fetch(request, opts);
    if (import.meta.env.DEV) return response;
    return withErrorPage(request, response);
  },
});
