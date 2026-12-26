import CustomerForm from "./customer-form.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import type { Doc, Id } from "@/convex/_generated/dataModel";

export default function CustomerDialog({
  open,
  onOpenChange,
  customer,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  customer?: Doc<"customers">;
  onSaved: (id: Id<"customers">) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="font-heading">
            {customer ? "Edit customer" : "New customer"}
          </DialogTitle>
          <DialogDescription>
            {customer ? customer.number : "A customer ID is assigned when you save."}
          </DialogDescription>
        </DialogHeader>
        <CustomerForm customer={customer} onSaved={onSaved} />
      </DialogContent>
    </Dialog>
  );
}
