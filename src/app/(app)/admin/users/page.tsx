import { redirect } from "next/navigation";
import { createClient, getProfile } from "@/lib/supabase/server";
import type { Profile } from "@/lib/types";
import { UsersManager } from "@/components/admin/users-manager";

export const metadata = { title: "Users · Inventory Tracker" };

export default async function UsersPage() {
  const profile = await getProfile();
  if (profile?.role !== "admin") redirect("/dashboard");

  const supabase = await createClient();
  const { data } = await supabase.from("profiles").select("*").order("created_at");

  return (
    <div className="space-y-4 p-3 sm:p-4">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Users</h1>
        <p className="text-sm text-muted-foreground">
          Standard users run the whole device workflow. Admins additionally manage users, sites,
          settings and imports.
        </p>
      </div>

      <UsersManager users={(data ?? []) as Profile[]} currentUserId={profile.id} />
    </div>
  );
}
