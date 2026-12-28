import { useAction } from "convex/react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import RequirePermission from "@/components/app/require-permission.tsx";
import PageHeader from "@/components/page-header.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { api } from "@/convex/_generated/api.js";
import { errorMessage } from "@/lib/errors.ts";

export const Route = createFileRoute("/_app/paystack-return")({
  validateSearch: (search: Record<string, unknown>) => ({
    reference:
      typeof search.reference === "string" ? search.reference : undefined,
  }),
  head: () => ({ meta: [{ title: "Paystack payment result" }] }),
  component: () => (
    <RequirePermission anyOf={["pos.view", "pos.checkout"]}>
      <PaystackReturn />
    </RequirePermission>
  ),
});

function PaystackReturn() {
  const { reference } = Route.useSearch();
  const verify = useAction(api.paystack.verifyCheckout);
  const [verification, setVerification] = useState<{
    reference: string;
    message: string;
  }>();
  const message = !reference
    ? "The Paystack payment reference is missing."
    : verification?.reference === reference
      ? verification.message
      : "Verifying your Paystack payment…";

  useEffect(() => {
    if (!reference) return;
    let active = true;
    void verify({ reference })
      .then((result) => {
        if (!active) return;
        if (result.status === "succeeded") {
          setVerification({
            reference,
            message: "Payment verified and applied to the invoice.",
          });
        } else if (result.status === "pending") {
          setVerification({
            reference,
            message:
              "Paystack has not confirmed the payment yet. The invoice will update when confirmation arrives.",
          });
        } else if (result.status === "review") {
          setVerification({
            reference,
            message:
              "Paystack confirmed a payment that needs administrator reconciliation. Do not retry the payment.",
          });
        } else if (result.status === "failed") {
          setVerification({
            reference,
            message: "Paystack did not complete the payment.",
          });
        } else {
          setVerification({
            reference,
            message: "This Paystack payment reference was not found.",
          });
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setVerification({
            reference,
            message: errorMessage(
              error,
              "Could not verify the Paystack payment.",
            ),
          });
        }
      });
    return () => {
      active = false;
    };
  }, [reference, verify]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Paystack payment"
        description="Payment confirmation is checked securely with Paystack."
      />
      <Card className="max-w-2xl">
        <CardContent className="space-y-4 p-5">
          <p role="status" className="text-sm">
            {message}
          </p>
          <Button nativeButton={false} render={<Link to="/pos" />}>
            Return to POS
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
