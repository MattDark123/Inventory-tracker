import Link from "next/link";
import { PackageCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ScanConsole } from "@/components/scan/scan-console";

export const metadata = { title: "Scan · Inventory Tracker" };

export default function ScanPage() {
  return (
    <div className="space-y-4 p-3 sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Scan devices</h1>
          <p className="text-sm text-muted-foreground">
            Build a queue with the camera, a barcode scanner, or a pasted list, then apply one
            action to the lot.
          </p>
        </div>

        <Button variant="outline" asChild>
          <Link href="/scan/receipt">
            <PackageCheck className="h-4 w-4" />
            Receipt a shipment
          </Link>
        </Button>
      </div>

      <ScanConsole />
    </div>
  );
}
