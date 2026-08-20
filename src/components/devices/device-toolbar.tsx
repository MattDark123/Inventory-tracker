"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Bookmark,
  CheckSquare,
  Download,
  Loader2,
  Plus,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  CONDITIONS,
  DEVICE_STATUSES,
  DEVICE_TYPES,
  ROLE_DESCRIPTIONS,
} from "@/lib/constants";
import { savedViewPresets } from "@/lib/device-filters";
import type { Site } from "@/lib/types";
import { cn, pluralise } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useTableParams } from "@/components/devices/use-table-params";
import { DateRangeFilter, MultiSelectFilter } from "@/components/devices/multi-select-filter";
import { useSelection } from "@/components/selection/selection-provider";
import { selectAllFiltered } from "@/server/actions/devices";
import { NewDeviceDialog } from "@/components/devices/new-device-dialog";

export function DeviceToolbar({
  sites,
  facets,
  total,
  roles,
}: {
  sites: Site[];
  facets: { roles: string[]; models: string[]; has_unroled: boolean };
  total: number;
  /** Admin-managed role list for the new-device form. */
  roles: string[];
}) {
  const { searchParams, setParams, clearAll, get, getMany, pending } = useTableParams();
  const selection = useSelection();

  const [showAdvanced, setShowAdvanced] = useState(false);
  const [selectingAll, setSelectingAll] = useState(false);
  const [newOpen, setNewOpen] = useState(false);

  // Local mirror so typing feels instant while the URL update is debounced.
  const urlQ = get("q");
  const [search, setSearch] = useState(urlQ);
  const [syncedQ, setSyncedQ] = useState(urlQ);

  // Adjusting state during render, rather than in an effect: when the URL
  // changes underneath us (a saved view, the back button) the box follows it
  // without a second render pass. React re-runs this component immediately and
  // discards the first pass, so nothing flashes.
  if (urlQ !== syncedQ) {
    setSyncedQ(urlQ);
    setSearch(urlQ);
  }

  useEffect(() => {
    if (search === urlQ) return;
    const timer = setTimeout(() => setParams({ q: search || null }), 300);
    return () => clearTimeout(timer);
  }, [search, urlQ, setParams]);

  const siteOptions = useMemo(
    () =>
      sites.map((s) => ({
        value: s.id,
        label: s.name,
        hint: s.is_office ? "Office / stock" : (s.code ?? undefined),
      })),
    [sites],
  );

  const roleOptions = useMemo(() => {
    const options = facets.roles.map((r) => ({
      value: r,
      label: r,
      hint: ROLE_DESCRIPTIONS[r],
    }));
    if (facets.has_unroled) {
      options.push({ value: "(none)", label: "(no role)", hint: "Resident devices" });
    }
    return options;
  }, [facets]);

  const modelOptions = useMemo(
    () => facets.models.map((m) => ({ value: m, label: m })),
    [facets.models],
  );

  const activeCount = countActive(searchParams);

  async function handleSelectAllFiltered() {
    setSelectingAll(true);
    const params = Object.fromEntries(searchParams.entries());
    const result = await selectAllFiltered(params);
    setSelectingAll(false);

    if (!result.ok) {
      toast.error(result.error ?? "Could not select all filtered devices.");
      return;
    }

    const { added, duplicates } = selection.addMany(
      (result.devices as Array<Record<string, unknown>>).map((d) => ({
        id: d.id as string,
        serial_number: d.serial_number as string,
        asset_tag: (d.asset_tag as string) ?? null,
        device_type: d.device_type as "carer" | "resident",
        status: d.status as "in_office" | "allocated" | "shipped" | "returned",
        condition: d.condition as "good" | "damaged" | "faulty" | "lost",
        assigned_name: (d.assigned_name as string) ?? null,
        site_name: ((d.site as { name?: string } | null)?.name as string) ?? null,
      })),
    );

    if (result.truncated) {
      toast.warning(
        `Added ${added} devices — the selection is capped at 5,000. Narrow your filters to reach the remaining ${(result.total - 5000).toLocaleString("en-AU")}.`,
      );
    } else {
      toast.success(
        `Added ${pluralise(added, "device")} to the queue` +
          (duplicates > 0 ? ` (${duplicates} already queued)` : ""),
      );
    }
  }

  const exportHref = `/api/devices/export?${searchParams.toString()}`;

  return (
    <div className="space-y-2 px-3 py-3 sm:px-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search serial, asset tag, name, model…"
            className="pl-8 pr-8"
            aria-label="Search devices"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
              aria-label="Clear search"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="h-9 gap-1.5">
              <Bookmark className="h-4 w-4" />
              <span className="hidden sm:inline">Views</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-64">
            <DropdownMenuLabel>Common views</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {savedViewPresets().map((preset) => (
              <DropdownMenuItem key={preset.name} asChild>
                <Link href={`/devices?${preset.query}`} className="flex flex-col items-start gap-0.5">
                  <span className="font-medium">{preset.name}</span>
                  <span className="text-xs text-muted-foreground">{preset.description}</span>
                </Link>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        <Button
          variant={showAdvanced ? "secondary" : "outline"}
          size="sm"
          className="h-9 gap-1.5"
          onClick={() => setShowAdvanced((v) => !v)}
        >
          <SlidersHorizontal className="h-4 w-4" />
          <span className="hidden sm:inline">Filters</span>
          {activeCount > 0 && (
            <span className="rounded bg-primary px-1.5 text-xs text-primary-foreground">
              {activeCount}
            </span>
          )}
        </Button>

        <div className="ml-auto flex items-center gap-2">
          {pending && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}

          <Button
            variant="outline"
            size="sm"
            className="h-9 gap-1.5"
            onClick={handleSelectAllFiltered}
            disabled={selectingAll || total === 0}
            title="Add every device matching the current filters to the selection queue"
          >
            {selectingAll ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <CheckSquare className="h-4 w-4" />
            )}
            <span className="hidden md:inline">
              Select all {total > 0 ? total.toLocaleString("en-AU") : ""}
            </span>
            <span className="md:hidden">All</span>
          </Button>

          <Button variant="outline" size="sm" className="h-9 gap-1.5" asChild>
            <a href={exportHref}>
              <Download className="h-4 w-4" />
              <span className="hidden md:inline">Export CSV</span>
            </a>
          </Button>

          <Button size="sm" className="h-9 gap-1.5" onClick={() => setNewOpen(true)}>
            <Plus className="h-4 w-4" />
            <span className="hidden md:inline">New device</span>
          </Button>
        </div>
      </div>

      {/* Always-visible quick filters — the ones used every day. */}
      <div className="flex flex-wrap items-center gap-2">
        <MultiSelectFilter
          label="Status"
          options={DEVICE_STATUSES.map((s) => ({ value: s.value, label: s.label, hint: s.hint }))}
          selected={getMany("status")}
          onChange={(v) => setParams({ status: v })}
        />
        <MultiSelectFilter
          label="Type"
          options={DEVICE_TYPES}
          selected={getMany("type")}
          onChange={(v) => setParams({ type: v })}
        />
        <MultiSelectFilter
          label="Site"
          options={siteOptions}
          selected={getMany("site")}
          onChange={(v) => setParams({ site: v })}
          searchable
        />
        <MultiSelectFilter
          label="Condition"
          options={CONDITIONS}
          selected={getMany("condition")}
          onChange={(v) => setParams({ condition: v })}
        />
        <DateRangeFilter
          label="Expected return"
          from={get("due_from")}
          to={get("due_to")}
          onChange={(from, to) => setParams({ due_from: from || null, due_to: to || null })}
        />
        <Button
          variant={get("overdue") === "1" ? "secondary" : "outline"}
          size="sm"
          className={cn("h-8 border-dashed font-normal", get("overdue") === "1" && "border-solid")}
          onClick={() => setParams({ overdue: get("overdue") === "1" ? null : "1" })}
        >
          Overdue only
        </Button>

        {activeCount > 0 && (
          <Button variant="ghost" size="sm" className="h-8 gap-1 text-xs" onClick={clearAll}>
            <X className="h-3.5 w-3.5" />
            Clear all
          </Button>
        )}
      </div>

      {showAdvanced && (
        <div className="grid gap-2 rounded-lg border bg-muted/30 p-3 sm:grid-cols-2 lg:grid-cols-3">
          <LabelledInput
            label="Serial number contains"
            value={get("serial")}
            onChange={(v) => setParams({ serial: v || null })}
          />
          <LabelledInput
            label="Asset tag contains"
            value={get("asset_tag")}
            onChange={(v) => setParams({ asset_tag: v || null })}
          />
          <LabelledInput
            label="Assigned name contains"
            value={get("assigned")}
            onChange={(v) => setParams({ assigned: v || null })}
          />
          <LabelledInput
            label="Latest note contains"
            value={get("note")}
            onChange={(v) => setParams({ note: v || null })}
          />

          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-muted-foreground">Role</span>
            <MultiSelectFilter
              label="Any role"
              options={roleOptions}
              selected={getMany("role")}
              onChange={(v) => setParams({ role: v })}
              className="w-full"
              emptyText="No roles recorded yet"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-muted-foreground">Hardware model</span>
            <MultiSelectFilter
              label="Any model"
              options={modelOptions}
              selected={getMany("model")}
              onChange={(v) => setParams({ model: v })}
              className="w-full"
              emptyText="No models recorded yet"
            />
          </div>

          <DateRangeFilter
            label="Allocated"
            from={get("allocated_from")}
            to={get("allocated_to")}
            onChange={(from, to) =>
              setParams({ allocated_from: from || null, allocated_to: to || null })
            }
          />
          <DateRangeFilter
            label="Shipped"
            from={get("shipped_from")}
            to={get("shipped_to")}
            onChange={(from, to) =>
              setParams({ shipped_from: from || null, shipped_to: to || null })
            }
          />
          <DateRangeFilter
            label="Returned"
            from={get("returned_from")}
            to={get("returned_to")}
            onChange={(from, to) =>
              setParams({ returned_from: from || null, returned_to: to || null })
            }
          />
          <DateRangeFilter
            label="Last updated"
            from={get("updated_from")}
            to={get("updated_to")}
            onChange={(from, to) =>
              setParams({ updated_from: from || null, updated_to: to || null })
            }
          />
        </div>
      )}

      <NewDeviceDialog open={newOpen} onOpenChange={setNewOpen} roles={roles} />
    </div>
  );
}

function LabelledInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const [local, setLocal] = useState(value);
  const [synced, setSynced] = useState(value);

  // Same render-time sync as the search box above.
  if (value !== synced) {
    setSynced(value);
    setLocal(value);
  }

  useEffect(() => {
    if (local === value) return;
    const timer = setTimeout(() => onChange(local), 300);
    return () => clearTimeout(timer);
  }, [local, value, onChange]);

  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <Input
        value={local}
        onChange={(e) => setLocal(e.target.value)}
        className="h-8"
        placeholder="Any"
      />
    </div>
  );
}

const IGNORED_PARAMS = new Set(["sort", "dir", "page", "size"]);

function countActive(params: URLSearchParams) {
  let n = 0;
  for (const [key, value] of params.entries()) {
    if (IGNORED_PARAMS.has(key) || !value) continue;
    n++;
  }
  return n;
}
