import { createClient, getProfile } from "@/lib/supabase/server";
import type { Site } from "@/lib/types";
import { SitesManager } from "@/components/sites/sites-manager";

export const metadata = { title: "Sites · Inventory Tracker" };

export default async function SitesPage() {
  const supabase = await createClient();

  const [sitesResult, countsResult, profile] = await Promise.all([
    supabase.from("sites").select("*").order("is_office", { ascending: false }).order("name"),
    supabase.rpc("dashboard_summary"),
    getProfile(),
  ]);

  const summary = countsResult.data as { by_site?: { id: string; total: number; overdue: number }[] } | null;
  const counts = new Map(
    (summary?.by_site ?? []).map((s) => [s.id, { total: s.total, overdue: s.overdue }]),
  );

  return (
    <div className="space-y-4 p-3 sm:p-4">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Sites</h1>
        <p className="text-sm text-muted-foreground">
          The places devices get shipped to. Keeping this a managed list rather than free text is
          what makes per-site reporting reliable.
        </p>
      </div>

      <SitesManager
        sites={(sitesResult.data ?? []) as Site[]}
        counts={Object.fromEntries(counts)}
        isAdmin={profile?.role === "admin"}
      />
    </div>
  );
}
