import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "convex/react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import GateScreen from "./gate-screen.tsx";
import TextField from "@/components/form/text-field.tsx";
import { Button } from "@/components/ui/button.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { api } from "@/convex/_generated/api.js";
import { useAuth } from "@/hooks/use-auth.ts";
import { errorMessage } from "@/lib/errors.ts";

const schema = z.object({
  businessName: z.string().trim().min(1, "Enter the business name"),
  businessPhone: z.string().trim(),
  businessEmail: z.union([z.literal(""), z.email("Enter a valid email")]),
  ownerName: z.string().trim().min(1, "Enter your name"),
  branchName: z.string().trim().min(1, "Enter a branch name"),
  branchCode: z.string().trim().min(1, "Enter a short code").max(8, "Up to 8 characters"),
});

export default function SetupForm() {
  const { user } = useAuth();
  const setup = useMutation(api.session.setup);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      businessName: "",
      businessPhone: "",
      businessEmail: "",
      ownerName: [user?.firstName, user?.lastName].filter(Boolean).join(" "),
      branchName: "Main Branch",
      branchCode: "MAIN",
    },
  });

  const submit = handleSubmit(async (values) => {
    try {
      await setup(values);
      toast.success("Your business is ready");
    } catch (error) {
      toast.error(errorMessage(error, "Setup failed. Please try again."));
    }
  });

  return (
    <GateScreen
      title="Set up your business"
      description={`You are signed in as ${user?.email || "this account"}. Finishing this makes you the Super Administrator.`}
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        <TextField label="Business name" placeholder="Sparkle Wash & Carpets" error={errors.businessName?.message} {...register("businessName")} />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="Business phone" placeholder="0712 345 678" error={errors.businessPhone?.message} {...register("businessPhone")} />
          <TextField label="Business email" type="email" placeholder="hello@example.com" error={errors.businessEmail?.message} {...register("businessEmail")} />
        </div>
        <TextField label="Your full name" placeholder="John Kamau" error={errors.ownerName?.message} {...register("ownerName")} />
        <div className="grid grid-cols-[1fr_7rem] gap-4">
          <TextField label="First branch" error={errors.branchName?.message} {...register("branchName")} />
          <TextField label="Code" error={errors.branchCode?.message} {...register("branchCode")} />
        </div>
        <Button type="submit" className="w-full" disabled={isSubmitting}>
          {isSubmitting ? <Spinner /> : null}
          Create workspace
        </Button>
        <SignInButton variant="ghost" className="w-full" />
      </form>
    </GateScreen>
  );
}
