import { redirect } from "next/navigation";
import { createClient, getProfile } from "@/lib/supabase/server";
import type { Site } from "@/lib/types";
import { ImportWizard } from "@/components/import/import-wizard";

export const metadata = { title: "Import · Inventory Tracker" };

export default async function ImportPage() {
  const profile = await getProfile();
  if (profile?.role !== "admin") redirect("/devices");

  const supabase = await createClient();
  const { data } = await supabase.from("sites").select("*").order("name");

  return (
    <div className="space-y-4 p-3 sm:p-4">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Import devices</h1>
        <p className="text-sm text-muted-foreground">
          Bring the fleet across from ServiceNow. Map your columns once and the importer handles
          the rest.
        </p>
      </div>

      <ImportWizard sites={(data ?? []) as Site[]} />
    </div>
  );
}
