import { useMutation } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import GateScreen from "./gate-screen.tsx";
import { Button } from "@/components/ui/button.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { api } from "@/convex/_generated/api.js";
import { errorMessage } from "@/lib/errors.ts";

export default function InviteScreen({ businessName }: { businessName: string }) {
  const accept = useMutation(api.session.acceptInvite);
  const [pending, setPending] = useState(false);

  const join = async () => {
    setPending(true);
    try {
      await accept({});
    } catch (error) {
      toast.error(errorMessage(error, "Could not join. Please try again."));
      setPending(false);
    }
  };

  return (
    <GateScreen
      title={`Join ${businessName}`}
      description="Your email matches a staff invitation."
    >
      <div className="space-y-2">
        <Button className="w-full" onClick={join} disabled={pending}>
          Accept invitation
        </Button>
        <SignInButton variant="ghost" className="w-full" />
      </div>
    </GateScreen>
  );
}
