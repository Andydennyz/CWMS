import { toast } from "sonner";
import { errorMessage } from "./errors.ts";

/** Runs a mutation with the usual toasts. Resolves to `false` when it failed. */
export async function runAction(
  action: () => Promise<unknown>,
  success: string,
  failure: string,
): Promise<boolean> {
  try {
    await action();
    toast.success(success);
    return true;
  } catch (error) {
    toast.error(errorMessage(error, failure));
    return false;
  }
}
