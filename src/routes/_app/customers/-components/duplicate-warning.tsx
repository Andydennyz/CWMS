import { Link } from "@tanstack/react-router";
import { TriangleAlert } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert.tsx";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel";
import { useAuthedQuery } from "@/hooks/use-authed-query.ts";
import { useDebounce } from "@/hooks/use-debounce.ts";

const REASONS = { phone: "same phone", email: "same email", name: "same name" } as const;

export default function DuplicateWarning({
  phone,
  email,
  fullName,
  excludeId,
}: {
  phone: string;
  email: string;
  fullName: string;
  excludeId?: Id<"customers">;
}) {
  const [query] = useDebounce(JSON.stringify({ phone, email, fullName }), 400);
  const values = JSON.parse(query) as { phone: string; email: string; fullName: string };
  const matches = useAuthedQuery(api.customers.queries.findDuplicates, { ...values, excludeId });
  if (!matches?.length) return null;

  return (
    <Alert>
      <TriangleAlert />
      <AlertTitle>Possible duplicate</AlertTitle>
      <AlertDescription>
        {matches.map((match) => (
          <Link
            key={match._id}
            to="/customers/$customerId"
            params={{ customerId: match._id }}
            className="block underline"
          >
            {match.fullName} · {match.number} ({REASONS[match.reason]})
          </Link>
        ))}
      </AlertDescription>
    </Alert>
  );
}
