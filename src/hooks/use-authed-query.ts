import { useConvexAuth, useQuery, type OptionalRestArgsOrSkip } from "convex/react";
import type { FunctionArgs, FunctionReference, FunctionReturnType } from "convex/server";

/** `useQuery` for private data: waits until Convex has the signed-in token. */
export function useAuthedQuery<Query extends FunctionReference<"query">>(
  query: Query,
  args: FunctionArgs<Query> | "skip",
): FunctionReturnType<Query> | undefined {
  const { isAuthenticated } = useConvexAuth();
  const rest = [isAuthenticated ? args : "skip"] as OptionalRestArgsOrSkip<Query>;
  return useQuery(query, ...rest);
}
