import { Suspense } from "react";
import { AlertCircle } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { applyFilters, parseFilters, type RawSearchParams } from "@/lib/device-filters";
import type { DeviceRow, Site } from "@/lib/types";
import { DeviceToolbar } from "@/components/devices/device-toolbar";
import { DeviceTable } from "@/components/devices/device-table";
import { DevicePagination } from "@/components/devices/device-pagination";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata = { title: "Devices · Inventory Tracker" };

type PageProps = { searchParams: Promise<RawSearchParams> };

export default async function DevicesPage({ searchParams }: PageProps) {
  const params = await searchParams;

  return (
    <div className="flex flex-col">
      <Suspense fallback={<TableSkeleton />} key={JSON.stringify(params)}>
        <DevicesView params={params} />
      </Suspense>
    </div>
  );
}

async function DevicesView({ params }: { params: RawSearchParams }) {
  const filters = parseFilters(params);
  const supabase = await createClient();

  const from = (filters.page - 1) * filters.size;
  const to = from + filters.size - 1;

  let query = supabase
    .from("devices")
    .select("*, site:sites(id, name)", { count: "exact" });

  query = applyFilters(query as never, filters) as typeof query;

  const [{ data, error, count }, sitesResult, facetsResult, rolesResult, settingsResult] =
    await Promise.all([
    query
      .order(filters.sort, { ascending: filters.dir === "asc", nullsFirst: false })
      // Stable tiebreaker so paging never repeats or skips a row.
      .order("id", { ascending: true })
      .range(from, to),
    supabase.from("sites").select("*").order("is_office", { ascending: false }).order("name"),
    supabase.rpc("device_facets"),
    supabase
      .from("device_roles")
      .select("label")
      .eq("is_active", true)
      .order("sort_order")
      .order("label"),
    supabase.from("app_settings").select("value").eq("key", "default_columns").maybeSingle(),
  ]);

  if (error) {
    return (
      <div className="m-4 flex items-start gap-3 rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
        <div>
          <p className="font-medium">Could not load devices</p>
          <p className="mt-1 text-muted-foreground">{error.message}</p>
          <p className="mt-2 text-xs text-muted-foreground">
            If this is a fresh deployment, check that the migrations in{" "}
            <code className="rounded bg-muted px-1">supabase/migrations</code> have been applied.
          </p>
        </div>
      </div>
    );
  }

  const rows = (data ?? []) as unknown as DeviceRow[];
  const sites = (sitesResult.data ?? []) as Site[];
  const facets = (facetsResult.data ?? { roles: [], models: [], has_unroled: false }) as {
    roles: string[];
    models: string[];
    has_unroled: boolean;
  };
  const total = count ?? 0;

  // device_roles arrives after the first migration; tolerate its absence so an
  // un-migrated deployment degrades to the built-in picker rather than erroring.
  const roles = (rolesResult.data ?? []).map((r) => r.label as string);
  const defaultColumns = Array.isArray(settingsResult.data?.value)
    ? (settingsResult.data.value as string[])
    : [];

  return (
    <>
      <DeviceToolbar sites={sites} facets={facets} total={total} roles={roles} />
      <DeviceTable
        rows={rows}
        total={total}
        roles={roles}
        defaultColumns={defaultColumns}
      />
      <DevicePagination total={total} page={filters.page} size={filters.size} />
    </>
  );
}

function TableSkeleton() {
  return (
    <div className="space-y-3 p-4">
      <Skeleton className="h-9 w-full max-w-md" />
      <Skeleton className="h-9 w-full" />
      <div className="space-y-1.5">
        {Array.from({ length: 12 }).map((_, i) => (
          <Skeleton key={i} className="h-10 w-full" />
        ))}
      </div>
    </div>
  );
}
