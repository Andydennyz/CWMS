import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Printer, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { carpetTagUrl } from "@/lib/carpet-tag.ts";
import { errorMessage } from "@/lib/errors.ts";

type CarpetTag = {
  trackingNumber: string;
  description: string;
};

export default function CarpetTagPrintDialog({
  open,
  onOpenChange,
  orderNumber,
  carpets,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orderNumber: string;
  carpets: CarpetTag[];
}) {
  const [generated, setGenerated] = useState<{
    key: string;
    codes?: string[];
    error?: string;
  }>();
  const [retryCount, setRetryCount] = useState(0);
  const tagSignature = JSON.stringify(
    carpets.map((carpet) => [carpet.trackingNumber, carpet.description]),
  );
  const generationKey = `${orderNumber}|${tagSignature}|${retryCount}`;
  const currentGeneration =
    generated?.key === generationKey ? generated : undefined;
  const codes = currentGeneration?.codes;

  useEffect(() => {
    if (!open) return;
    document.body.classList.add("carpet-tags-printing");
    return () => document.body.classList.remove("carpet-tags-printing");
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let active = true;

    const generateCodes = async () => {
      try {
        const origin = window.location.origin;
        const generated = await Promise.all(
          carpets.map((carpet) =>
            QRCode.toDataURL(carpetTagUrl(origin, carpet.trackingNumber), {
              errorCorrectionLevel: "Q",
              margin: 2,
              width: 240,
            }),
          ),
        );
        if (active) setGenerated({ key: generationKey, codes: generated });
      } catch (error) {
        if (active) {
          setGenerated({
            key: generationKey,
            error: errorMessage(
              error,
              "Could not generate the carpet QR codes",
            ),
          });
        }
      }
    };

    void generateCodes();
    return () => {
      active = false;
    };
  }, [open, orderNumber, carpets, generationKey]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="carpet-tag-print-dialog max-h-[92dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="font-heading">
            Print carpet QR tags
          </DialogTitle>
          <p className="text-sm text-muted-foreground">
            Scan a tag while signed in to open the matching carpet order.
          </p>
        </DialogHeader>
        {currentGeneration?.error ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/40 p-3 text-sm"
          >
            <p>{currentGeneration.error}</p>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setRetryCount((count) => count + 1)}
            >
              <RefreshCw />
              Retry
            </Button>
          </div>
        ) : codes ? (
          <div className="carpet-tag-preview max-h-[55dvh] overflow-auto rounded-lg bg-muted p-3">
            <div className="carpet-tag-print-sheet">
              {carpets.map((carpet, index) => (
                <article
                  key={carpet.trackingNumber}
                  className="carpet-tag-label flex items-center gap-3 rounded-md border border-dashed border-black/40 bg-white p-3 text-black"
                >
                  <img
                    className="carpet-tag-qr size-24 shrink-0"
                    src={codes[index]}
                    alt={`QR code for ${carpet.trackingNumber}`}
                  />
                  <div className="min-w-0 space-y-1">
                    <p className="text-[10px] font-semibold tracking-wide uppercase">
                      Carpet cleaning
                    </p>
                    <p className="break-all font-mono text-sm font-bold">
                      {carpet.trackingNumber}
                    </p>
                    <p className="line-clamp-2 text-xs">{carpet.description}</p>
                    <p className="font-mono text-[10px]">Order {orderNumber}</p>
                  </div>
                </article>
              ))}
            </div>
          </div>
        ) : (
          <p className="rounded-lg border p-4 text-sm text-muted-foreground">
            Preparing QR tags…
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            Close
          </Button>
          <Button
            type="button"
            disabled={!codes}
            onClick={() => window.print()}
          >
            <Printer />
            Print {carpets.length} tag{carpets.length === 1 ? "" : "s"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
