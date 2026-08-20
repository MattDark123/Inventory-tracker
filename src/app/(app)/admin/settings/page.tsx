import { redirect } from "next/navigation";
import { createClient, getProfile } from "@/lib/supabase/server";
import { SettingsForm } from "@/components/admin/settings-form";
import { RolesManager, type DeviceRole } from "@/components/admin/roles-manager";
import { ColumnsManager } from "@/components/admin/columns-manager";

export const metadata = { title: "Settings · Inventory Tracker" };

export default async function SettingsPage() {
  const profile = await getProfile();
  if (profile?.role !== "admin") redirect("/dashboard");

  const supabase = await createClient();

  const [settingsResult, rolesResult] = await Promise.all([
    supabase.from("app_settings").select("key, value").in("key", ["default_loan_days", "default_columns"]),
    supabase.from("device_roles").select("*").order("sort_order").order("label"),
  ]);

  const settings = new Map((settingsResult.data ?? []).map((r) => [r.key as string, r.value]));

  const loanDays = Number(settings.get("default_loan_days") ?? 30);
  const rawColumns = settings.get("default_columns");
  const defaultColumns = Array.isArray(rawColumns) ? (rawColumns as string[]) : [];

  return (
    <div className="space-y-4 p-3 sm:p-4">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Settings</h1>
        <p className="text-sm text-muted-foreground">
          Defaults and pick-lists that apply across the whole fleet.
        </p>
      </div>

      <SettingsForm defaultLoanDays={Number.isFinite(loanDays) ? loanDays : 30} />

      <RolesManager roles={(rolesResult.data ?? []) as DeviceRole[]} />

      <ColumnsManager defaultColumns={defaultColumns} />
    </div>
  );
}
