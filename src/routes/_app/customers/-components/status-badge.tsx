import { Badge } from "@/components/ui/badge.tsx";
import { CUSTOMER_STATUSES, type CustomerStatus } from "@/convex/shared/customers.ts";

const VARIANTS = {
  active: "secondary",
  inactive: "outline",
  blocked: "destructive",
} as const;

export default function StatusBadge({ status }: { status: CustomerStatus }) {
  return <Badge variant={VARIANTS[status]}>{CUSTOMER_STATUSES[status]}</Badge>;
}
