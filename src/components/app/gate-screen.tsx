import type { ReactNode } from "react";
import BrandMark from "@/components/brand-mark.tsx";
import ThemeToggle from "@/components/theme-toggle.tsx";

/** Full-screen frame for sign-in, setup and no-access states. */
export default function GateScreen({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col bg-radial-[at_50%_0%] from-primary/15 via-background to-background">
      <header className="flex items-center justify-between p-4">
        <BrandMark />
        <ThemeToggle />
      </header>
      <main className="flex flex-1 items-center justify-center p-4">
        <div className="w-full max-w-md space-y-6 rounded-2xl border bg-card/80 p-6 shadow-xl backdrop-blur md:p-8">
          <div className="space-y-2">
            <h1 className="font-heading text-2xl font-semibold tracking-tight">{title}</h1>
            <p className="text-sm text-muted-foreground">{description}</p>
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}
