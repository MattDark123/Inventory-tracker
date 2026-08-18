import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import type { Site } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { ReceiptConsole } from "@/components/scan/receipt-console";

export const metadata = { title: "Receipt a shipment · Inventory Tracker" };

export default async function ReceiptPage() {
  const supabase = await createClient();
  const { data } = await supabase
    .from("sites")
    .select("*")
    .eq("is_office", false)
    .order("name");

  return (
    <div className="space-y-4 p-3 sm:p-4">
      <div>
        <Button variant="ghost" size="sm" className="-ml-2 mb-1 gap-1.5" asChild>
          <Link href="/scan">
            <ArrowLeft className="h-4 w-4" />
            Back to scanning
          </Link>
        </Button>
        <h1 className="text-xl font-semibold tracking-tight">Receipt a shipment</h1>
        <p className="text-sm text-muted-foreground">
          Scan a returned box against what the system says is still out at that site.
        </p>
      </div>

      <ReceiptConsole sites={(data ?? []) as Site[]} />
    </div>
  );
}
