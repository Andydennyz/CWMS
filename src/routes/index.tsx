import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Building2, Car, Fingerprint, ReceiptText, ScrollText, Users } from "lucide-react";
import BrandMark from "@/components/brand-mark.tsx";
import ThemeToggle from "@/components/theme-toggle.tsx";
import { Button } from "@/components/ui/button.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { useAuth } from "@/hooks/use-auth.ts";
import { site } from "@/lib/site.ts";

export const Route = createFileRoute("/")({
  component: Index,
});

const FEATURES = [
  { icon: Car, code: "QUEUE", title: "A live wash queue", text: "Check in by number plate, assign an attendant and bay, and follow each vehicle through inspection." },
  { icon: ReceiptText, code: "BILL", title: "Release only when settled", text: "Vehicles leave after inspection and payment or approved credit, with a printable receipt." },
  { icon: Users, code: "CRM", title: "One customer register", text: "Search by name, phone or customer ID. Duplicate numbers are caught before they are saved." },
  { icon: Fingerprint, code: "RBAC", title: "Access by role", text: "Cashiers, drivers, managers and owners each see only what their role allows." },
  { icon: Building2, code: "MULTI", title: "Ready for branches", text: "View one branch or the whole business, with staff kept to their own location." },
  { icon: ScrollText, code: "LOG", title: "An honest paper trail", text: "Changes to customers, staff, roles and settings are recorded with who and when." },
];

function Index() {
  const { user } = useAuth();
  const cta = user ? (
    <Button size="lg" render={<Link to="/overview" />} nativeButton={false}>
      Open workspace
      <ArrowRight />
    </Button>
  ) : (
    <SignInButton size="lg" signInText="Staff sign in" />
  );

  return (
    <div className="min-h-screen bg-radial-[at_80%_0%] from-chart-2/20 via-background to-background">
      <header className="mx-auto flex max-w-6xl items-center justify-between p-4 md:p-6">
        <BrandMark />
        <ThemeToggle />
      </header>
      <main className="mx-auto max-w-6xl px-4 pb-20 md:px-6">
        <section className="max-w-3xl space-y-6 py-16 md:py-28">
          <p className="font-mono text-xs text-primary uppercase dark:text-chart-1">
            &gt; car wash + carpet cleaning operations
          </p>
          <h1 className="font-heading text-4xl font-semibold tracking-tight text-balance md:text-6xl">
            The back office your wash bays deserve.
          </h1>
          <p className="max-w-xl text-lg text-muted-foreground">{site.tagline}</p>
          {cta}
        </section>
        <section className="grid gap-px overflow-hidden rounded-2xl border bg-border sm:grid-cols-2">
          {FEATURES.map((feature) => (
            <article key={feature.code} className="space-y-3 bg-card p-6 md:p-8">
              <div className="flex items-center justify-between">
                <feature.icon className="size-5 text-primary dark:text-chart-1" />
                <span className="font-mono text-xs text-muted-foreground">{feature.code}</span>
              </div>
              <h2 className="font-heading text-lg font-semibold">{feature.title}</h2>
              <p className="text-sm text-muted-foreground">{feature.text}</p>
            </article>
          ))}
        </section>
      </main>
      <footer className="mx-auto max-w-6xl border-t px-4 py-6 font-mono text-xs text-muted-foreground md:px-6">
        © {new Date().getFullYear()} {site.name}
      </footer>
    </div>
  );
}
