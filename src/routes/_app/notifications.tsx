import { createFileRoute } from "@tanstack/react-router";
import NotificationsPage from "./notifications/-components/notifications-page.tsx";

export const Route = createFileRoute("/_app/notifications")({
  head: () => ({ meta: [{ title: "Notifications" }] }),
  component: NotificationsPage,
});
