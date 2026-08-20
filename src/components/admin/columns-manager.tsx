"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { setDefaultColumns } from "@/server/actions/roles";

/** Mirrors the column list in the devices table. */
export const CONFIGURABLE_COLUMNS: { key: string; label: string }[] = [
  { key: "asset_tag", label: "Asset Tag" },
  { key: "device_type", label: "Type" },
  { key: "role", label: "Role" },
  { key: "assigned_name", label: "Assigned Name" },
  { key: "site", label: "Site / Location" },
  { key: "status", label: "Status" },
  { key: "date_allocated", label: "Allocated" },
  { key: "date_shipped", label: "Shipped" },
  { key: "expected_return_date", label: "Expected Return" },
  { key: "date_returned", label: "Returned" },
  { key: "condition", label: "Condition" },
  { key: "hardware_model", label: "Model" },
  { key: "latest_note", label: "Latest Note" },
  { key: "updated_at", label: "Updated" },
];

/** Everything except the note column, which is long and noisy by default. */
const BUILT_IN_DEFAULT = CONFIGURABLE_COLUMNS.filter((c) => c.key !== "latest_note").map(
  (c) => c.key,
);

export function ColumnsManager({ defaultColumns }: { defaultColumns: string[] }) {
  const router = useRouter();
  const [selected, setSelected] = useState<string[]>(
    defaultColumns.length ? defaultColumns : BUILT_IN_DEFAULT,
  );
  const [pending, setPending] = useState(false);

  function toggle(key: string) {
    setSelected((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  }

  async function save() {
    setPending(true);
    // Store in the canonical column order, not the order they were clicked.
    const ordered = CONFIGURABLE_COLUMNS.filter((c) => selected.includes(c.key)).map((c) => c.key);
    const result = await setDefaultColumns(ordered);
    setPending(false);

    if (!result.ok) {
      toast.error(result.error ?? "Could not save those columns.");
      return;
    }

    toast.success("Default columns updated");
    router.refresh();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Default table columns</CardTitle>
        <CardDescription>
          Which columns the devices table shows to someone who hasn&apos;t set their own. Serial
          Number is always shown and pinned. Anyone can still change their own view from the
          Columns menu on the table — this only sets the starting point.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
          {CONFIGURABLE_COLUMNS.map((col) => (
            <label
              key={col.key}
              className="flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm hover:bg-accent"
            >
              <input
                type="checkbox"
                checked={selected.includes(col.key)}
                onChange={() => toggle(col.key)}
                className="h-4 w-4"
              />
              {col.label}
            </label>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={save} disabled={pending}>
            {pending && <Loader2 className="h-4 w-4 animate-spin" />}
            Save default columns
          </Button>
          <Button
            variant="ghost"
            onClick={() => setSelected(BUILT_IN_DEFAULT)}
            disabled={pending}
          >
            <RotateCcw className="h-4 w-4" />
            Reset to built-in
          </Button>
          <span className="text-sm text-muted-foreground">
            {selected.length} of {CONFIGURABLE_COLUMNS.length} shown
          </span>
        </div>

        <p className="text-xs text-muted-foreground">
          Users who have already customised their columns keep their own choice. To pick this up
          themselves, they can clear their selection from the Columns menu.
        </p>
      </CardContent>
    </Card>
  );
}
