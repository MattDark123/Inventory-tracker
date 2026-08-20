"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ChevronsUpDown, Columns3, PackageOpen } from "lucide-react";
import { CONDITIONS, DEVICE_TYPES, TYPE_LABEL, type SortableColumn } from "@/lib/constants";
import type { DeviceRow } from "@/lib/types";
import { cn, formatDate, formatDateTime, isOverdue, relativeDays } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useSelection, type SelectedDevice } from "@/components/selection/selection-provider";
import { StatusBadge, ConditionBadge } from "@/components/devices/status-badge";
import { useTableParams } from "@/components/devices/use-table-params";
import { EditableCell } from "@/components/devices/editable-cell";

type ColumnKey =
  | "asset_tag"
  | "device_type"
  | "role"
  | "assigned_name"
  | "site"
  | "status"
  | "date_allocated"
  | "date_shipped"
  | "expected_return_date"
  | "date_returned"
  | "condition"
  | "hardware_model"
  | "latest_note"
  | "updated_at";

type ColumnDef = {
  key: ColumnKey;
  label: string;
  sortKey?: SortableColumn;
  className?: string;
  defaultVisible?: boolean;
};

const COLUMNS: ColumnDef[] = [
  { key: "asset_tag", label: "Asset Tag", sortKey: "asset_tag" },
  { key: "device_type", label: "Type", sortKey: "device_type" },
  { key: "role", label: "Role", sortKey: "role" },
  { key: "assigned_name", label: "Assigned Name", sortKey: "assigned_name" },
  { key: "site", label: "Site / Location" },
  { key: "status", label: "Status", sortKey: "status" },
  { key: "date_allocated", label: "Allocated", sortKey: "date_allocated" },
  { key: "date_shipped", label: "Shipped", sortKey: "date_shipped" },
  { key: "expected_return_date", label: "Expected Return", sortKey: "expected_return_date" },
  { key: "date_returned", label: "Returned", sortKey: "date_returned" },
  { key: "condition", label: "Condition", sortKey: "condition" },
  { key: "hardware_model", label: "Model", sortKey: "hardware_model" },
  { key: "latest_note", label: "Latest Note", defaultVisible: false },
  { key: "updated_at", label: "Updated", sortKey: "updated_at" },
];

const STORAGE_KEY = "inventory-tracker:columns";

export function toSelected(row: DeviceRow): SelectedDevice {
  return {
    id: row.id,
    serial_number: row.serial_number,
    asset_tag: row.asset_tag,
    device_type: row.device_type,
    status: row.status,
    condition: row.condition,
    assigned_name: row.assigned_name,
    site_name: row.site?.name ?? null,
  };
}

export function DeviceTable({
  rows,
  total,
  roles,
  defaultColumns,
}: {
  rows: DeviceRow[];
  total: number;
  /** Admin-managed role list backing the inline Role editor. */
  roles: string[];
  /** Admin-set starting column visibility, used until a user picks their own. */
  defaultColumns: string[];
}) {
  const { get, setParams } = useTableParams();
  const selection = useSelection();

  const [hidden, setHidden] = useState<Set<ColumnKey>>(() => {
    // An admin-configured list wins over the built-in defaults; a user's own
    // choice, once made, wins over both.
    const defaults = defaultColumns.length
      ? new Set(
          COLUMNS.filter((c) => !defaultColumns.includes(c.key)).map((c) => c.key),
        )
      : new Set(COLUMNS.filter((c) => c.defaultVisible === false).map((c) => c.key));

    if (typeof window === "undefined") return defaults;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return new Set(JSON.parse(raw) as ColumnKey[]);
    } catch {
      // Fall through to defaults.
    }
    return defaults;
  });

  const visible = useMemo(() => COLUMNS.filter((c) => !hidden.has(c.key)), [hidden]);

  function toggleColumn(key: ColumnKey) {
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify([...next]));
      } catch {
        // Non-fatal: column choices just won't persist.
      }
      return next;
    });
  }

  const sort = get("sort") || "updated_at";
  const dir = get("dir") === "asc" ? "asc" : "desc";

  function toggleSort(column: SortableColumn) {
    if (sort === column) {
      setParams({ sort: column, dir: dir === "asc" ? "desc" : "asc" });
    } else {
      // Dates read most usefully newest-first; text ascending.
      const dateish = column.startsWith("date_") || column === "updated_at" || column === "expected_return_date";
      setParams({ sort: column, dir: dateish ? "desc" : "asc" });
    }
  }

  const pageIds = rows.map((r) => r.id);
  const selectedOnPage = pageIds.filter((id) => selection.has(id)).length;
  const allOnPageSelected = rows.length > 0 && selectedOnPage === rows.length;
  const someOnPageSelected = selectedOnPage > 0 && !allOnPageSelected;

  function togglePage() {
    if (allOnPageSelected) selection.removeMany(pageIds);
    else selection.addMany(rows.map(toSelected));
  }

  if (rows.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 border-y px-4 py-20 text-center">
        <PackageOpen className="h-8 w-8 text-muted-foreground" />
        <p className="font-medium">No devices match these filters</p>
        <p className="max-w-sm text-sm text-muted-foreground">
          {total === 0
            ? "Import your device list from the Import screen, or add a device manually."
            : "Try clearing a filter or widening a date range."}
        </p>
      </div>
    );
  }

  return (
    <div className="relative">
      <div className="flex items-center justify-between gap-2 border-y bg-muted/30 px-3 py-1.5">
        <p className="text-xs text-muted-foreground">
          {selectedOnPage > 0
            ? `${selectedOnPage} of ${rows.length} on this page selected`
            : `Showing ${rows.length} of ${total.toLocaleString("en-AU")}`}
        </p>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" className="h-7 gap-1.5 text-xs">
              <Columns3 className="h-3.5 w-3.5" />
              Columns
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="max-h-80 overflow-y-auto">
            <DropdownMenuLabel>Visible columns</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {COLUMNS.map((col) => (
              <DropdownMenuCheckboxItem
                key={col.key}
                checked={!hidden.has(col.key)}
                onCheckedChange={() => toggleColumn(col.key)}
                onSelect={(e) => e.preventDefault()}
              >
                {col.label}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Horizontal scroll container; the serial column stays pinned inside it. */}
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="pin-left-header w-10 bg-muted px-2">
                <Checkbox
                  checked={allOnPageSelected}
                  indeterminate={someOnPageSelected || undefined}
                  onCheckedChange={togglePage}
                  aria-label="Select all rows on this page"
                />
              </TableHead>
              <TableHead
                className="pin-left-header left-10 min-w-[9rem] bg-muted shadow-[1px_0_0_0_var(--color-border)]"
              >
                <SortButton
                  label="Serial Number"
                  column="serial_number"
                  active={sort === "serial_number"}
                  dir={dir}
                  onClick={toggleSort}
                />
              </TableHead>
              {visible.map((col) => (
                <TableHead key={col.key} className={cn("whitespace-nowrap", col.className)}>
                  {col.sortKey ? (
                    <SortButton
                      label={col.label}
                      column={col.sortKey}
                      active={sort === col.sortKey}
                      dir={dir}
                      onClick={toggleSort}
                    />
                  ) : (
                    col.label
                  )}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>

          <TableBody>
            {rows.map((row) => {
              const selected = selection.has(row.id);
              const overdue = isOverdue(row.expected_return_date, row.status);
              return (
                <TableRow
                  key={row.id}
                  data-state={selected ? "selected" : undefined}
                  className={cn(selected && "bg-muted")}
                >
                  <TableCell
                    className={cn(
                      "pin-left w-10 px-2",
                      selected ? "bg-muted" : "bg-background group-hover:bg-muted/50",
                    )}
                  >
                    <Checkbox
                      checked={selected}
                      onCheckedChange={() => selection.toggle(toSelected(row))}
                      aria-label={`Select ${row.serial_number}`}
                    />
                  </TableCell>

                  <TableCell
                    className={cn(
                      "pin-left left-10 font-mono text-sm font-medium shadow-[1px_0_0_0_var(--color-border)]",
                      selected ? "bg-muted" : "bg-background group-hover:bg-muted/50",
                    )}
                  >
                    <Link
                      href={`/devices/${row.id}`}
                      className="underline-offset-4 hover:underline"
                    >
                      {row.serial_number}
                    </Link>
                  </TableCell>

                  {visible.map((col) => (
                    <TableCell key={col.key} className="whitespace-nowrap">
                      <Cell row={row} col={col.key} overdue={overdue} roles={roles} />
                    </TableCell>
                  ))}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

function SortButton({
  label,
  column,
  active,
  dir,
  onClick,
}: {
  label: string;
  column: SortableColumn;
  active: boolean;
  dir: "asc" | "desc";
  onClick: (c: SortableColumn) => void;
}) {
  const Icon = !active ? ChevronsUpDown : dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <button
      type="button"
      onClick={() => onClick(column)}
      className={cn(
        "-ml-1 inline-flex items-center gap-1 rounded px-1 py-0.5 hover:text-foreground",
        active && "text-foreground",
      )}
      aria-label={`Sort by ${label}`}
    >
      {label}
      <Icon className={cn("h-3 w-3", active ? "opacity-100" : "opacity-40")} />
    </button>
  );
}

function Cell({
  row,
  col,
  overdue,
  roles,
}: {
  row: DeviceRow;
  col: ColumnKey;
  overdue: boolean;
  roles: string[];
}) {
  const muted = <span className="text-muted-foreground">—</span>;

  switch (col) {
    case "asset_tag":
      return (
        <EditableCell
          deviceId={row.id}
          field="asset_tag"
          value={row.asset_tag}
          placeholder="Asset tag"
          display={
            row.asset_tag ? <span className="font-mono text-xs">{row.asset_tag}</span> : muted
          }
        />
      );

    case "device_type":
      return (
        <EditableCell
          deviceId={row.id}
          field="device_type"
          value={row.device_type}
          options={DEVICE_TYPES.map((t) => ({ value: t.value, label: t.label }))}
          display={<span className="text-sm">{TYPE_LABEL[row.device_type]}</span>}
        />
      );

    case "role":
      return (
        <EditableCell
          deviceId={row.id}
          field="role"
          value={row.role}
          // Free text behind the picker, so "Other" can be anything.
          options={roles.map((r) => ({ value: r, label: r }))}
          allowCustom
          placeholder="Role"
          disabled={row.device_type !== "carer"}
          disabledReason={
            row.device_type !== "carer" ? "Only carer devices have a role" : undefined
          }
          display={row.role ? <span className="text-sm">{row.role}</span> : muted}
        />
      );

    case "assigned_name":
      return (
        <EditableCell
          deviceId={row.id}
          field="assigned_name"
          value={row.assigned_name}
          placeholder="Assigned name"
          display={
            row.assigned_name ? <span className="text-sm">{row.assigned_name}</span> : muted
          }
        />
      );

    case "site":
      // Site moves through allocate/ship/receipt, never by typing over it.
      return (
        <EditableCell
          deviceId={row.id}
          field="site_id"
          value={null}
          disabled
          disabledReason="Site changes through Allocate, Ship and Receipt"
          display={row.site ? <span className="text-sm">{row.site.name}</span> : muted}
        />
      );

    case "status":
      return (
        <EditableCell
          deviceId={row.id}
          field="status"
          value={null}
          disabled
          disabledReason="Status changes through the workflow actions"
          display={<StatusBadge status={row.status} overdue={overdue} />}
        />
      );

    case "date_allocated":
      return <span className="text-sm">{formatDate(row.date_allocated)}</span>;

    case "date_shipped":
      return <span className="text-sm">{formatDate(row.date_shipped)}</span>;

    case "expected_return_date":
      if (!row.expected_return_date) return muted;
      return (
        <span className={cn("text-sm", overdue && "font-medium text-destructive")}>
          {formatDate(row.expected_return_date)}
          {row.status === "shipped" && (
            <span
              className={cn("ml-1.5 text-xs", overdue ? "text-destructive" : "text-muted-foreground")}
            >
              ({relativeDays(row.expected_return_date)})
            </span>
          )}
        </span>
      );

    case "date_returned":
      return <span className="text-sm">{formatDate(row.date_returned)}</span>;

    case "condition":
      return (
        <EditableCell
          deviceId={row.id}
          field="condition"
          value={row.condition}
          options={CONDITIONS.map((c) => ({ value: c.value, label: c.label }))}
          display={<ConditionBadge condition={row.condition} />}
        />
      );

    case "hardware_model":
      return (
        <EditableCell
          deviceId={row.id}
          field="hardware_model"
          value={row.hardware_model}
          placeholder="e.g. iPad 9th Gen"
          display={
            row.hardware_model ? <span className="text-sm">{row.hardware_model}</span> : muted
          }
        />
      );

    case "latest_note":
      return row.latest_note ? (
        <span
          className="block max-w-[18rem] truncate text-sm text-muted-foreground"
          title={row.latest_note}
        >
          {row.latest_note}
        </span>
      ) : (
        muted
      );

    case "updated_at":
      return <span className="text-sm text-muted-foreground">{formatDateTime(row.updated_at)}</span>;
  }
}
