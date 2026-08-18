import Link from "next/link";
import {
  AlertTriangle,
  Building2,
  CalendarClock,
  Inbox,
  PackageCheck,
  Send,
  Warehouse,
} from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { CONDITION_LABEL, HISTORY_LABEL } from "@/lib/constants";
import type { DashboardSummary } from "@/lib/types";
import { formatDateTime } from "@/lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata = { title: "Dashboard · Inventory Tracker" };

export default async function DashboardPage() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("dashboard_summary");

  if (error || !data) {
    return (
      <div className="m-4 rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm">
        <p className="font-medium">Could not load the dashboard</p>
        <p className="mt-1 text-muted-foreground">
          {error?.message ?? "No data returned."} Check that the migrations in{" "}
          <code className="rounded bg-muted px-1">supabase/migrations</code> have been applied.
        </p>
      </div>
    );
  }

  const summary = data as DashboardSummary;
  const status = summary.by_status ?? {};

  return (
    <div className="space-y-4 p-3 sm:p-4">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Dashboard</h1>
        <p className="text-sm text-muted-foreground">
          {summary.total.toLocaleString("en-AU")} devices tracked ·{" "}
          {(summary.by_type.carer ?? 0).toLocaleString("en-AU")} carer,{" "}
          {(summary.by_type.resident ?? 0).toLocaleString("en-AU")} resident
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <StatCard
          label="In Office"
          value={status.in_office ?? 0}
          icon={Warehouse}
          href="/devices?status=in_office"
          hint="Available to allocate"
        />
        <StatCard
          label="Allocated"
          value={status.allocated ?? 0}
          icon={PackageCheck}
          href="/devices?status=allocated"
          hint="Pending shipment"
        />
        <StatCard
          label="Shipped"
          value={status.shipped ?? 0}
          icon={Send}
          href="/devices?status=shipped"
          hint="Out at site"
        />
        <StatCard
          label="Returned"
          value={status.returned ?? 0}
          icon={Inbox}
          href="/devices?status=returned"
          hint="Awaiting receipt"
        />
        <StatCard
          label="Due this week"
          value={summary.due_this_week}
          icon={CalendarClock}
          href="/devices?status=shipped&sort=expected_return_date&dir=asc"
          hint="Expected back within 7 days"
        />
        <StatCard
          label="Overdue"
          value={summary.overdue}
          icon={AlertTriangle}
          href="/devices?overdue=1&sort=expected_return_date&dir=asc"
          hint="Past expected return"
          tone={summary.overdue > 0 ? "destructive" : undefined}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Building2 className="h-4 w-4" />
              Devices by site
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {summary.by_site.length === 0 ? (
              <p className="p-5 text-sm text-muted-foreground">No sites yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-y bg-muted/50 text-xs text-muted-foreground">
                      <th className="px-4 py-2 text-left font-semibold">Site</th>
                      <th className="px-3 py-2 text-right font-semibold">Total</th>
                      <th className="px-3 py-2 text-right font-semibold">Allocated</th>
                      <th className="px-3 py-2 text-right font-semibold">Shipped</th>
                      <th className="px-3 py-2 text-right font-semibold">Returned</th>
                      <th className="px-4 py-2 text-right font-semibold">Overdue</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.by_site.map((site) => (
                      <tr key={site.id} className="border-b last:border-0 hover:bg-muted/40">
                        <td className="px-4 py-2">
                          <Link
                            href={`/devices?site=${site.id}`}
                            className="font-medium underline-offset-4 hover:underline"
                          >
                            {site.name}
                          </Link>
                          {site.is_office && (
                            <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
                              Office
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{site.total}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">
                          {site.allocated}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">
                          {site.shipped}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">
                          {site.returned}
                        </td>
                        <td className="px-4 py-2 text-right tabular-nums">
                          {site.overdue > 0 ? (
                            <span className="font-medium text-destructive">{site.overdue}</span>
                          ) : (
                            <span className="text-muted-foreground">0</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Condition</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {(["good", "damaged", "faulty", "lost"] as const).map((key) => {
                const value = summary.by_condition[key] ?? 0;
                const pct = summary.total > 0 ? (value / summary.total) * 100 : 0;
                return (
                  <Link
                    key={key}
                    href={`/devices?condition=${key}`}
                    className="block rounded-md p-1 hover:bg-accent"
                  >
                    <div className="flex items-baseline justify-between text-sm">
                      <span>{CONDITION_LABEL[key]}</span>
                      <span className="tabular-nums text-muted-foreground">
                        {value.toLocaleString("en-AU")}
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
                      <div
                        className={
                          key === "good"
                            ? "h-full bg-emerald-500"
                            : key === "damaged"
                              ? "h-full bg-orange-500"
                              : key === "faulty"
                                ? "h-full bg-red-500"
                                : "h-full bg-zinc-500"
                        }
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </Link>
                );
              })}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Recent activity</CardTitle>
            </CardHeader>
            <CardContent>
              {summary.recent_activity.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nothing has happened yet.</p>
              ) : (
                <ol className="space-y-2.5">
                  {summary.recent_activity.map((entry) => (
                    <li key={entry.id} className="text-sm">
                      <span className="font-medium">{HISTORY_LABEL[entry.event_type]}</span>{" "}
                      <span className="font-mono text-xs">{entry.serial_number}</span>
                      <span className="block text-xs text-muted-foreground">
                        {entry.actor_name || "System"} · {formatDateTime(entry.created_at)}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

function StatCard({
  label,
  value,
  icon: Icon,
  href,
  hint,
  tone,
}: {
  label: string;
  value: number;
  icon: typeof Send;
  href: string;
  hint: string;
  tone?: "destructive";
}) {
  return (
    <Link
      href={href}
      className={
        tone === "destructive"
          ? "rounded-xl border border-destructive/40 bg-destructive/5 p-4 transition-colors hover:bg-destructive/10"
          : "rounded-xl border bg-card p-4 transition-colors hover:bg-accent"
      }
    >
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium text-muted-foreground">{label}</span>
        <Icon
          className={
            tone === "destructive" ? "h-4 w-4 text-destructive" : "h-4 w-4 text-muted-foreground"
          }
        />
      </div>
      <p
        className={
          tone === "destructive"
            ? "mt-1 text-2xl font-semibold tabular-nums text-destructive"
            : "mt-1 text-2xl font-semibold tabular-nums"
        }
      >
        {value.toLocaleString("en-AU")}
      </p>
      <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>
    </Link>
  );
}
