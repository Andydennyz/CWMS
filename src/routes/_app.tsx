import { convexQuery } from "@convex-dev/react-query";
import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Outlet } from "@tanstack/react-router";
import AppShell from "@/components/app/app-shell.tsx";
import GateScreen from "@/components/app/gate-screen.tsx";
import InviteScreen from "@/components/app/invite-screen.tsx";
import SetupForm from "@/components/app/setup-form.tsx";
import SubscriptionRenewal from "@/components/app/subscription-renewal.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { api } from "@/convex/_generated/api.js";
import { useAuth } from "@/hooks/use-auth.ts";

const sessionQuery = convexQuery(api.session.get, {});

export const Route = createFileRoute("/_app")({
  loader: async ({ context }) => {
    await context.queryClient.ensureQueryData(sessionQuery);
  },
  head: () => ({ meta: [{ name: "robots", content: "noindex" }] }),
  pendingComponent: () => <Skeleton className="m-6 h-[80vh]" />,
  component: AppLayout,
});

function AppLayout() {
  const { user } = useAuth();
  if (!user) {
    return (
      <GateScreen
        title="Sign in to continue"
        description="This workspace is for staff only."
      >
        <SignInButton className="w-full" />
      </GateScreen>
    );
  }
  return <StaffGate />;
}

function StaffGate() {
  const { data: session } = useSuspenseQuery(sessionQuery);

  switch (session.status) {
    case "active":
      return (
        <AppShell session={session}>
          <Outlet />
        </AppShell>
      );
    case "setup_required":
      return <SetupForm />;
    case "invited":
      return <InviteScreen businessName={session.businessName} />;
    case "no_access":
      return (
        <GateScreen
          title="No access yet"
          description={`${session.businessName} has no invitation for ${session.email || "this account"}. Ask an administrator to add your email under Employees, then refresh.`}
        >
          <SignInButton variant="secondary" className="w-full" />
        </GateScreen>
      );
    case "suspended":
      return (
        <GateScreen
          title="Access suspended"
          description={`Your access to ${session.businessName} is turned off. Speak to an administrator.`}
        >
          <SignInButton variant="secondary" className="w-full" />
        </GateScreen>
      );
    case "subscription_expired":
      return (
        <GateScreen
          title="Workspace subscription expired"
          description={`${session.businessName}'s trial or paid period ended on ${new Date(session.expiresAt).toLocaleDateString()}. Workspace access is suspended until renewal.`}
        >
          {session.canRenew ? (
            <SubscriptionRenewal />
          ) : (
            <p className="text-center text-sm text-muted-foreground">
              Ask your workspace Super Administrator to renew the subscription.
            </p>
          )}
          <SignInButton variant="secondary" className="w-full" />
        </GateScreen>
      );
    case "signed_out":
      return (
        <GateScreen
          title="Please sign in again"
          description="We could not load your account."
        >
          <SignInButton variant="secondary" className="w-full" />
        </GateScreen>
      );
  }
}
