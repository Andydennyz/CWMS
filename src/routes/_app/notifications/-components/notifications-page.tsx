import { useMutation } from "convex/react";
import { createElement, useMemo, useState, type FormEvent } from "react";
import {
  Bell,
  Mail,
  MessageSquare,
  RotateCw,
  Send,
  Smartphone,
} from "lucide-react";
import { toast } from "sonner";
import PageHeader from "@/components/page-header.tsx";
import { useWorkspace } from "@/components/app/workspace-context.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card.tsx";
import { Input } from "@/components/ui/input.tsx";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { api } from "@/convex/_generated/api.js";
import type { FunctionReturnType } from "convex/server";
import type { Id } from "@/convex/_generated/dataModel";
import { useAuthedQuery } from "@/hooks/use-authed-query.ts";
import { errorMessage } from "@/lib/errors.ts";

type NotificationWorkspace = FunctionReturnType<
  typeof api.notifications.workspace
>;
type NotificationTemplate = NotificationWorkspace["templates"][number];
type NotificationCustomer = NotificationWorkspace["customers"][number];
type NotificationMessage = NotificationWorkspace["messages"][number];

const CHANNELS = [
  { value: "sms", label: "SMS", icon: Smartphone },
  { value: "whatsapp", label: "WhatsApp", icon: MessageSquare },
  { value: "email", label: "Email", icon: Mail },
] as const;

const EVENTS = [
  { value: "carpet_quote", label: "Carpet quote shared" },
  { value: "carpet_stage", label: "Carpet processing stage changed" },
  { value: "pickup_delivery", label: "Pickup/delivery update" },
  { value: "wash_ready", label: "Car wash ready for pickup" },
] as const;

function formatStatus(status: string) {
  return status.replaceAll("_", " ");
}

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function statusVariant(status: string) {
  if (status === "delivered" || status === "sent") return "default";
  if (status === "failed") return "destructive";
  return "secondary";
}

function ManualComposer({
  branchId,
  customers,
}: {
  branchId: Id<"branches">;
  customers: NotificationCustomer[];
}) {
  const send = useMutation(api.notifications.sendMessage);
  const eligible = useMemo(
    () =>
      customers.filter(
        (customer) =>
          customer.status === "active" &&
          customer.messageConsentAt &&
          customer.messageConsentChannel === customer.preferredChannel,
      ),
    [customers],
  );
  const [customerId, setCustomerId] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const customer =
    eligible.find((option) => option._id === customerId) ?? eligible[0];

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!customer || !body.trim()) return;
    if (customer.preferredChannel === "phone") {
      toast.error("Choose a customer with messaging consent.");
      return;
    }
    setSending(true);
    try {
      await send({
        branchId,
        customerId: customer._id,
        channel: customer.preferredChannel,
        subject: customer.preferredChannel === "email" ? subject : undefined,
        body,
      });
      toast.success("Message queued");
      setBody("");
      setSubject("");
    } catch (error) {
      toast.error(errorMessage(error, "Could not queue the message"));
    } finally {
      setSending(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Send className="size-4" />
          Send a message
        </CardTitle>
        <CardDescription>
          Only active customers who opted in to their saved preferred channel
          are available.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {eligible.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No customers in this branch currently have valid messaging consent.
          </p>
        ) : (
          <form className="grid gap-4 md:grid-cols-2" onSubmit={submit}>
            <label className="grid gap-1.5 text-sm md:col-span-2">
              <span className="font-medium">Customer and channel</span>
              <select
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
                value={customer?._id ?? ""}
                onChange={(event) => setCustomerId(event.target.value)}
              >
                {eligible.map((option) => (
                  <option key={option._id} value={option._id}>
                    {option.fullName} · {option.preferredChannel}
                  </option>
                ))}
              </select>
            </label>
            {customer?.preferredChannel === "email" && (
              <label className="grid gap-1.5 text-sm md:col-span-2">
                <span className="font-medium">Subject</span>
                <Input
                  value={subject}
                  maxLength={160}
                  onChange={(event) => setSubject(event.target.value)}
                  required
                />
              </label>
            )}
            <label className="grid gap-1.5 text-sm md:col-span-2">
              <span className="font-medium">Message</span>
              <Textarea
                value={body}
                maxLength={5000}
                onChange={(event) => setBody(event.target.value)}
                required
                rows={4}
              />
            </label>
            <div className="md:col-span-2">
              <Button type="submit" disabled={sending || !customer}>
                <Send />
                {sending ? "Queuing…" : "Queue message"}
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}

function TemplateEditor({
  branchId,
  templates,
  canManage,
}: {
  branchId: Id<"branches">;
  templates: NotificationTemplate[];
  canManage: boolean;
}) {
  const [eventKey, setEventKey] =
    useState<(typeof EVENTS)[number]["value"]>("carpet_quote");
  const [channel, setChannel] =
    useState<(typeof CHANNELS)[number]["value"]>("sms");
  const selected = templates.find(
    (template) =>
      template.eventKey === eventKey && template.channel === channel,
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>Message templates</CardTitle>
        <CardDescription>
          Edit branch-specific automatic messages. Placeholders are shown in the
          defaults; unsupported placeholders are rejected at send time.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 md:grid-cols-2">
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium">Automatic event</span>
            <select
              className="h-9 rounded-md border border-input bg-background px-2.5 text-sm"
              value={eventKey}
              onChange={(event) =>
                setEventKey(event.target.value as typeof eventKey)
              }
              disabled={!canManage}
            >
              {EVENTS.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium">Channel</span>
            <select
              className="h-9 rounded-md border border-input bg-background px-2.5 text-sm"
              value={channel}
              onChange={(event) =>
                setChannel(event.target.value as typeof channel)
              }
              disabled={!canManage}
            >
              {CHANNELS.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <TemplateFields
          key={`${branchId}:${eventKey}:${channel}:${selected?.updatedAt ?? "defaults"}`}
          branchId={branchId}
          eventKey={eventKey}
          channel={channel}
          selected={selected}
          canManage={canManage}
        />
      </CardContent>
    </Card>
  );
}

function TemplateFields({
  branchId,
  eventKey,
  channel,
  selected,
  canManage,
}: {
  branchId: Id<"branches">;
  eventKey: (typeof EVENTS)[number]["value"];
  channel: (typeof CHANNELS)[number]["value"];
  selected: NotificationTemplate | undefined;
  canManage: boolean;
}) {
  const save = useMutation(api.notifications.saveTemplate);
  const [subject, setSubject] = useState(selected?.subject ?? "");
  const [body, setBody] = useState(selected?.body ?? "");
  const [contentSid, setContentSid] = useState(
    selected?.twilioContentSid ?? "",
  );
  const [enabled, setEnabled] = useState(selected?.enabled ?? true);
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      await save({
        branchId,
        eventKey,
        channel,
        subject: channel === "email" ? subject : undefined,
        body,
        twilioContentSid: channel === "whatsapp" ? contentSid : undefined,
        enabled,
      });
      toast.success("Notification template saved");
    } catch (error) {
      toast.error(errorMessage(error, "Could not save the template"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="grid gap-4" onSubmit={submit}>
      {channel === "email" && (
        <label className="grid gap-1.5 text-sm">
          <span className="font-medium">Subject</span>
          <Input
            value={subject}
            maxLength={160}
            onChange={(event) => setSubject(event.target.value)}
            disabled={!canManage}
            required
          />
        </label>
      )}
      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">Message body</span>
        <Textarea
          value={body}
          maxLength={5000}
          onChange={(event) => setBody(event.target.value)}
          disabled={!canManage}
          required
          rows={5}
        />
      </label>
      {channel === "whatsapp" && (
        <label className="grid gap-1.5 text-sm">
          <span className="font-medium">
            Twilio WhatsApp Content SID (optional)
          </span>
          <Input
            value={contentSid}
            maxLength={80}
            onChange={(event) => setContentSid(event.target.value)}
            disabled={!canManage}
            placeholder="HX..."
          />
        </label>
      )}
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(event) => setEnabled(event.target.checked)}
          disabled={!canManage}
        />
        Enable automatic sending for this event and channel
      </label>
      <p className="text-xs text-muted-foreground">
        Default placeholders: customerName, orderNumber, approvalUrl, stageName,
        stopKind, confirmationUrl, jobNumber, branchName, branchPhone.
      </p>
      {canManage && (
        <div>
          <Button type="submit" disabled={saving}>
            {saving ? "Saving…" : "Save template"}
          </Button>
        </div>
      )}
    </form>
  );
}

function MessageHistory({
  messages,
  canSend,
  truncated,
}: {
  messages: NotificationMessage[];
  canSend: boolean;
  truncated: boolean;
}) {
  const retry = useMutation(api.notifications.retryMessage);
  const [retrying, setRetrying] = useState<string>();

  async function retryMessage(messageId: Id<"notificationMessages">) {
    setRetrying(messageId);
    try {
      await retry({ messageId });
      toast.success("Message queued for retry");
    } catch (error) {
      toast.error(errorMessage(error, "Could not retry the message"));
    } finally {
      setRetrying(undefined);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Message history</CardTitle>
        <CardDescription>
          Twilio updates SMS/WhatsApp delivery status. Email “sent” means Resend
          accepted the message; inbox delivery is not confirmed here.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {truncated && (
          <p className="text-sm text-muted-foreground">
            Showing the latest 200 messages for this branch.
          </p>
        )}
        {messages.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No messages have been recorded yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="border-b text-xs text-muted-foreground">
                <tr>
                  <th className="py-2 pr-3 font-medium">Customer</th>
                  <th className="py-2 pr-3 font-medium">Channel / event</th>
                  <th className="py-2 pr-3 font-medium">Message</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  <th className="py-2 pr-3 font-medium">Created</th>
                  <th className="py-2 font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {messages.map((message) => (
                  <tr key={message._id} className="align-top">
                    <td className="py-3 pr-3">
                      <div className="font-medium">{message.recipientName}</div>
                      <div className="text-xs text-muted-foreground">
                        {message.recipientAddress}
                      </div>
                    </td>
                    <td className="py-3 pr-3">
                      <div className="capitalize">{message.channel}</div>
                      <div className="text-xs text-muted-foreground">
                        {message.eventKey.replaceAll("_", " ")}
                      </div>
                    </td>
                    <td className="max-w-sm py-3 pr-3">
                      {message.subject && (
                        <div className="font-medium">{message.subject}</div>
                      )}
                      <div className="line-clamp-3 whitespace-pre-wrap text-muted-foreground">
                        {message.body}
                      </div>
                      {message.lastError && (
                        <div className="mt-1 text-xs text-destructive">
                          {message.lastError}
                        </div>
                      )}
                      <div className="mt-1 text-xs text-muted-foreground">
                        {message.attemptCount} attempt
                        {message.attemptCount === 1 ? "" : "s"}
                      </div>
                    </td>
                    <td className="py-3 pr-3">
                      <Badge variant={statusVariant(message.status)}>
                        {formatStatus(message.status)}
                      </Badge>
                    </td>
                    <td className="py-3 pr-3 text-xs text-muted-foreground">
                      {formatDate(message.createdAt)}
                    </td>
                    <td className="py-3">
                      {canSend &&
                        message.status === "failed" &&
                        message.retryable && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={
                              retrying === message._id ||
                              message.attemptCount >= 3
                            }
                            onClick={() => void retryMessage(message._id)}
                          >
                            <RotateCw />
                            Retry
                          </Button>
                        )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export default function NotificationsPage() {
  const { can, branchId, branches, employee } = useWorkspace();
  const activeBranchId: Id<"branches"> | undefined =
    branchId ??
    employee.branchId ??
    branches.find((branch) => branch.active)?._id;
  const [tab, setTab] = useState("messages");
  const workspace = useAuthedQuery(
    api.notifications.workspace,
    activeBranchId && can("notifications.view")
      ? { branchId: activeBranchId }
      : "skip",
  );

  if (!can("notifications.view")) {
    return (
      <div className="space-y-5">
        <PageHeader eyebrow="Customer communication" title="Notifications" />
        <p className="text-sm text-muted-foreground">
          Your role does not have access to notifications.
        </p>
      </div>
    );
  }
  if (!activeBranchId) {
    return (
      <div className="space-y-5">
        <PageHeader eyebrow="Customer communication" title="Notifications" />
        <p className="text-sm text-muted-foreground">
          Add or select an active branch to continue.
        </p>
      </div>
    );
  }
  if (!workspace) {
    return (
      <div className="space-y-5">
        <PageHeader eyebrow="Customer communication" title="Notifications" />
        <div className="rounded-xl border p-6 text-sm text-muted-foreground">
          Loading notifications…
        </div>
      </div>
    );
  }

  const canSend = can("notifications.send");
  const canManage = can("notifications.manage");

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={workspace.branch.name}
        title="Notifications"
        description="Send consent-based customer messages, manage automatic templates, and track delivery history."
      />
      <div className="grid gap-3 sm:grid-cols-3">
        {CHANNELS.map((item) => (
          <Card key={item.value}>
            <CardContent className="flex items-center gap-3 p-4">
              {createElement(item.icon, {
                className: "size-5 text-muted-foreground",
              })}
              <div>
                <div className="font-medium">{item.label}</div>
                <div className="text-xs text-muted-foreground">
                  Customer preference and recorded consent required
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="messages">
            <Bell />
            Messages and history
          </TabsTrigger>
          <TabsTrigger value="templates">Templates</TabsTrigger>
        </TabsList>
        <TabsContent value="messages" className="space-y-4 pt-3">
          {canSend && (
            <ManualComposer
              branchId={activeBranchId}
              customers={workspace.customers}
            />
          )}
          <MessageHistory
            messages={workspace.messages}
            canSend={canSend}
            truncated={workspace.messagesTruncated}
          />
        </TabsContent>
        <TabsContent value="templates" className="pt-3">
          <TemplateEditor
            branchId={activeBranchId}
            templates={workspace.templates}
            canManage={canManage}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
