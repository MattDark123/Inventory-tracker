import {
  DEFAULT_PAGE_SIZE,
  PAGE_SIZES,
  SORTABLE_COLUMNS,
  type SortableColumn,
} from "@/lib/constants";

export type RawSearchParams = Record<string, string | string[] | undefined>;

export type DeviceFilters = {
  q: string;
  serial: string;
  assetTag: string;
  assigned: string;
  note: string;
  types: string[];
  statuses: string[];
  roles: string[];
  conditions: string[];
  sites: string[];
  models: string[];
  allocatedFrom: string;
  allocatedTo: string;
  shippedFrom: string;
  shippedTo: string;
  dueFrom: string;
  dueTo: string;
  returnedFrom: string;
  returnedTo: string;
  updatedFrom: string;
  updatedTo: string;
  /** Convenience flag: shipped devices past their expected return date. */
  overdue: boolean;
  sort: SortableColumn;
  dir: "asc" | "desc";
  page: number;
  size: number;
};

function one(params: RawSearchParams, key: string): string {
  const v = params[key];
  const s = Array.isArray(v) ? v[0] : v;
  return (s ?? "").trim();
}

/** Multi-value params arrive as `?status=a,b` or repeated `?status=a&status=b`. */
function many(params: RawSearchParams, key: string): string[] {
  const v = params[key];
  if (v === undefined) return [];
  const parts = Array.isArray(v) ? v : [v];
  return [
    ...new Set(
      parts
        .flatMap((p) => p.split(","))
        .map((p) => p.trim())
        .filter(Boolean),
    ),
  ];
}

export function parseFilters(params: RawSearchParams): DeviceFilters {
  const sortRaw = one(params, "sort") as SortableColumn;
  const sizeRaw = Number(one(params, "size"));
  const pageRaw = Number(one(params, "page"));

  return {
    q: one(params, "q"),
    serial: one(params, "serial"),
    assetTag: one(params, "asset_tag"),
    assigned: one(params, "assigned"),
    note: one(params, "note"),
    types: many(params, "type"),
    statuses: many(params, "status"),
    roles: many(params, "role"),
    conditions: many(params, "condition"),
    sites: many(params, "site"),
    models: many(params, "model"),
    allocatedFrom: one(params, "allocated_from"),
    allocatedTo: one(params, "allocated_to"),
    shippedFrom: one(params, "shipped_from"),
    shippedTo: one(params, "shipped_to"),
    dueFrom: one(params, "due_from"),
    dueTo: one(params, "due_to"),
    returnedFrom: one(params, "returned_from"),
    returnedTo: one(params, "returned_to"),
    updatedFrom: one(params, "updated_from"),
    updatedTo: one(params, "updated_to"),
    overdue: one(params, "overdue") === "1",
    sort: SORTABLE_COLUMNS.includes(sortRaw) ? sortRaw : "updated_at",
    dir: one(params, "dir") === "asc" ? "asc" : "desc",
    page: Number.isFinite(pageRaw) && pageRaw > 0 ? Math.floor(pageRaw) : 1,
    size: (PAGE_SIZES as readonly number[]).includes(sizeRaw) ? sizeRaw : DEFAULT_PAGE_SIZE,
  };
}

/** Count of active filters, for the "clear filters" affordance. */
export function activeFilterCount(f: DeviceFilters): number {
  let n = 0;
  for (const v of [f.q, f.serial, f.assetTag, f.assigned, f.note]) if (v) n++;
  for (const v of [f.types, f.statuses, f.roles, f.conditions, f.sites, f.models]) {
    if (v.length) n++;
  }
  const ranges: [string, string][] = [
    [f.allocatedFrom, f.allocatedTo],
    [f.shippedFrom, f.shippedTo],
    [f.dueFrom, f.dueTo],
    [f.returnedFrom, f.returnedTo],
    [f.updatedFrom, f.updatedTo],
  ];
  for (const [a, b] of ranges) if (a || b) n++;
  if (f.overdue) n++;
  return n;
}

/** Escape PostgREST `ilike` wildcards so a literal % or _ is searched for. */
function likeTerm(value: string) {
  return `%${value.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/** A day-precision date input is inclusive of the whole day it names. */
function endOfDay(date: string) {
  return `${date}T23:59:59.999`;
}

type Filterable = {
  or(f: string): Filterable;
  ilike(col: string, pattern: string): Filterable;
  in(col: string, values: readonly string[]): Filterable;
  gte(col: string, value: string): Filterable;
  lte(col: string, value: string): Filterable;
  lt(col: string, value: string): Filterable;
  eq(col: string, value: unknown): Filterable;
  is(col: string, value: null): Filterable;
};

/**
 * Applies the filter set to a PostgREST query builder. Used by both the table
 * page and the CSV export so the two can never disagree.
 */
export function applyFilters<T extends Filterable>(query: T, f: DeviceFilters): T {
  let q = query as Filterable;

  // Hits the `search_text` generated column, which concatenates serial number,
  // asset tag, assigned name and model behind a single trigram index. A plain
  // .or() across the four real columns cannot use an index, because three of
  // them are citext.
  if (f.q) q = q.ilike("search_text", likeTerm(f.q));
  if (f.serial) q = q.ilike("serial_number", likeTerm(f.serial));
  if (f.assetTag) q = q.ilike("asset_tag", likeTerm(f.assetTag));
  if (f.assigned) q = q.ilike("assigned_name", likeTerm(f.assigned));
  if (f.note) q = q.ilike("latest_note", likeTerm(f.note));

  if (f.types.length) q = q.in("device_type", f.types);
  if (f.statuses.length) q = q.in("status", f.statuses);
  if (f.conditions.length) q = q.in("condition", f.conditions);
  if (f.models.length) q = q.in("hardware_model", f.models);

  if (f.roles.length) {
    // "(none)" is the UI's stand-in for resident devices, which carry no role.
    const real = f.roles.filter((r) => r !== "(none)");
    if (f.roles.includes("(none)")) {
      q = real.length
        ? q.or(`role.is.null,role.in.(${real.map((r) => `"${r.replace(/"/g, '""')}"`).join(",")})`)
        : q.is("role", null);
    } else {
      q = q.in("role", real);
    }
  }

  if (f.sites.length) q = q.in("site_id", f.sites);

  const ranges: [string, string, string][] = [
    ["date_allocated", f.allocatedFrom, f.allocatedTo],
    ["date_shipped", f.shippedFrom, f.shippedTo],
    ["date_returned", f.returnedFrom, f.returnedTo],
    ["updated_at", f.updatedFrom, f.updatedTo],
  ];
  for (const [col, from, to] of ranges) {
    if (from) q = q.gte(col, from);
    if (to) q = q.lte(col, endOfDay(to));
  }
  // expected_return_date is a plain date, so no end-of-day adjustment.
  if (f.dueFrom) q = q.gte("expected_return_date", f.dueFrom);
  if (f.dueTo) q = q.lte("expected_return_date", f.dueTo);

  if (f.overdue) {
    q = q.eq("status", "shipped").lt("expected_return_date", new Date().toISOString().slice(0, 10));
  }

  return q as T;
}

/** Rebuilds a query string, dropping empty values and resetting pagination. */
export function buildSearchParams(
  current: URLSearchParams,
  updates: Record<string, string | string[] | null>,
  options: { resetPage?: boolean } = {},
): URLSearchParams {
  const next = new URLSearchParams(current.toString());

  for (const [key, value] of Object.entries(updates)) {
    if (value === null || value === "" || (Array.isArray(value) && value.length === 0)) {
      next.delete(key);
    } else if (Array.isArray(value)) {
      next.set(key, value.join(","));
    } else {
      next.set(key, value);
    }
  }

  if (options.resetPage !== false && !("page" in updates)) next.delete("page");
  return next;
}

/**
 * Built-in views. A function rather than a constant because the date-relative
 * ones must be computed against today, not module-load time.
 */
export function savedViewPresets(): { name: string; description: string; query: string }[] {
  const today = new Date();
  const inAWeek = new Date(today);
  inAWeek.setDate(today.getDate() + 7);
  const iso = (d: Date) => d.toISOString().slice(0, 10);

  return [
  {
    name: "In Office stock",
    description: "Everything available to allocate",
    query: "status=in_office&sort=serial_number&dir=asc",
  },
  {
    name: "Due back this week",
    description: "Shipped devices with an expected return date in the next 7 days",
    query: `status=shipped&due_from=${iso(today)}&due_to=${iso(inAWeek)}&sort=expected_return_date&dir=asc`,
  },
  {
    name: "Overdue",
    description: "Shipped devices past their expected return date",
    query: "overdue=1&sort=expected_return_date&dir=asc",
  },
  {
    name: "Awaiting receipt",
    description: "Marked returned but not yet scanned back into stock",
    query: "status=returned&sort=date_returned&dir=asc",
  },
  {
    name: "Damaged or faulty",
    description: "Devices needing repair or write-off",
    query: "condition=damaged,faulty&sort=updated_at&dir=desc",
  },
  {
    name: "Lost / missing",
    description: "Devices flagged as never returned",
    query: "condition=lost&sort=updated_at&dir=desc",
  },
  ];
}
