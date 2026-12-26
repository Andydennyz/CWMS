import { Badge } from "@/components/ui/badge.tsx";
import { PAYMENT_STATUSES, type PaymentStatus } from "@/convex/shared/carWash.ts";
import { cn } from "@/lib/utils.ts";

const TONES: Record<PaymentStatus, string> = {
  unpaid: "bg-destructive/10 text-destructive dark:bg-destructive/20",
  partial: "bg-chart-4/15 text-foreground",
  credit: "bg-chart-2/15 text-foreground",
  paid: "bg-chart-3/20 text-foreground",
};

export default function PaymentBadge({ status }: { status: PaymentStatus }) {
  return (
    <Badge variant="secondary" className={cn(TONES[status])}>
      {PAYMENT_STATUSES[status]}
    </Badge>
  );
}
