import { useWorkspace } from "@/components/app/workspace-context.ts";
import { formatMoney } from "@/convex/shared/money.ts";

/** Formats integer cents in the business currency. */
export function useMoney() {
  const { business } = useWorkspace();
  return (cents: number) => formatMoney(cents, business.currency);
}
