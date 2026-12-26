import { createContext, useContext } from "react";
import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel";
import type { Permission } from "@/convex/shared/permissions.ts";

export type ActiveSession = Extract<
  FunctionReturnType<typeof api.session.get>,
  { status: "active" }
>;

export type Workspace = ActiveSession & {
  /** Branch being viewed; `undefined` means all branches. */
  branchId: Id<"branches"> | undefined;
  setBranchId: (id: Id<"branches"> | undefined) => void;
  /** UI convenience only: the server checks every request again. */
  can: (permission: Permission) => boolean;
};

export const WorkspaceContext = createContext<Workspace | null>(null);

export function useWorkspace(): Workspace {
  const workspace = useContext(WorkspaceContext);
  if (!workspace) throw new Error("useWorkspace must be used inside the app shell");
  return workspace;
}
