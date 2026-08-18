import { Suspense } from "react";
import { PackageSearch } from "lucide-react";
import { LoginForm } from "@/components/auth/login-form";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata = { title: "Sign in · Inventory Tracker" };

export default function LoginPage() {
  return (
    <main className="flex min-h-svh items-center justify-center bg-muted/40 p-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center gap-2 text-center">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary text-primary-foreground">
            <PackageSearch className="h-6 w-6" />
          </div>
          <h1 className="text-xl font-semibold tracking-tight">Inventory Tracker</h1>
          <p className="text-sm text-muted-foreground">
            Device allocation and returns across aged care sites
          </p>
        </div>

        <Suspense fallback={<Skeleton className="h-72 w-full rounded-xl" />}>
          <LoginForm />
        </Suspense>
      </div>
    </main>
  );
}
