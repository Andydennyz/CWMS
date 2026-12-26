import { Lock } from "lucide-react";
import type { ReactNode } from "react";
import { useWorkspace } from "./workspace-context.ts";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty.tsx";
import type { Permission } from "@/convex/shared/permissions.ts";

export default function RequirePermission({
  anyOf,
  children,
}: {
  anyOf: Permission[];
  children: ReactNode;
}) {
  const { can, roleName } = useWorkspace();
  if (anyOf.some(can)) return children;
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Lock />
        </EmptyMedia>
        <EmptyTitle>No access</EmptyTitle>
        <EmptyDescription>
          The {roleName} role cannot open this page. Ask an administrator if you need it.
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}
