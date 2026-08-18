import { redirect } from "next/navigation";
import { getProfile } from "@/lib/supabase/server";
import { AppNav } from "@/components/layout/app-nav";
import { SelectionProvider } from "@/components/selection/selection-provider";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const profile = await getProfile();
  if (!profile) redirect("/login");

  if (!profile.is_active) {
    return (
      <main className="flex min-h-svh items-center justify-center p-6 text-center">
        <div className="max-w-sm">
          <h1 className="text-lg font-semibold">Account deactivated</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Your access has been switched off. Contact an administrator to have it restored.
          </p>
          <form action="/auth/signout" method="post" className="mt-4">
            <button className="text-sm underline underline-offset-4">Sign out</button>
          </form>
        </div>
      </main>
    );
  }

  return (
    <SelectionProvider>
      <div className="flex min-h-svh flex-col">
        <AppNav profile={profile} />
        {/* pb leaves room for the mobile selection bar to sit above content. */}
        <main className="flex-1 pb-24">{children}</main>
      </div>
    </SelectionProvider>
  );
}
