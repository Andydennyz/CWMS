import { createFileRoute } from "@tanstack/react-router";
import { Bell } from "lucide-react";
import PlannedModule from "@/components/app/planned-module.tsx";

export const Route = createFileRoute("/_app/notifications")({
  head: () => ({ meta: [{ title: "Notifications" }] }),
  component: () => (
    <PlannedModule
      title="Notifications"
      icon={Bell}
      summary="Messages to customers and managers."
      features={["SMS, WhatsApp and email", "Message templates", "Delivery status and retries", "Message history"]}
    />
  ),
});
