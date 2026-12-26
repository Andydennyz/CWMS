import type { Doc } from "@/convex/_generated/dataModel";
import { formatDateTime } from "@/lib/format.ts";

export default function AuditTimeline({ entries }: { entries: Doc<"auditLogs">[] }) {
  return (
    <ol className="space-y-5 border-l pl-5">
      {entries.map((entry) => (
        <li key={entry._id} className="relative space-y-1">
          <span className="absolute top-1.5 -left-[25px] size-2 rounded-full bg-primary ring-4 ring-card" />
          <p className="text-sm font-medium break-words">{entry.summary}</p>
          <p className="font-mono text-xs text-muted-foreground">
            {formatDateTime(entry.at)} · {entry.actorName}
          </p>
          {entry.changes?.map((change) => (
            <p key={change.field} className="text-sm break-words text-muted-foreground">
              <span className="text-foreground">{change.field}:</span>{" "}
              {change.before === undefined && change.after === undefined
                ? "changed"
                : `${change.before ?? "empty"} → ${change.after ?? "empty"}`}
            </p>
          ))}
        </li>
      ))}
    </ol>
  );
}
