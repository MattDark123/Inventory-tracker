import { redirect } from "next/navigation";
import { createClient, getProfile } from "@/lib/supabase/server";
import { SettingsForm } from "@/components/admin/settings-form";

export const metadata = { title: "Settings · Inventory Tracker" };

export default async function SettingsPage() {
  const profile = await getProfile();
  if (profile?.role !== "admin") redirect("/dashboard");

  const supabase = await createClient();
  const { data } = await supabase
    .from("app_settings")
    .select("value")
    .eq("key", "default_loan_days")
    .maybeSingle();

  const loanDays = Number(data?.value ?? 30);

  return (
    <div className="space-y-4 p-3 sm:p-4">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Settings</h1>
        <p className="text-sm text-muted-foreground">
          Defaults that apply across the whole fleet.
        </p>
      </div>

      <SettingsForm defaultLoanDays={Number.isFinite(loanDays) ? loanDays : 30} />
    </div>
  );
}
