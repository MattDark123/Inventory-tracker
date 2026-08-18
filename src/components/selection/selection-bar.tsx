"use client";

import { usePathname } from "next/navigation";
import { useState } from "react";
import { ChevronUp, ListChecks, Trash2, X } from "lucide-react";
import { STATUS_LABEL } from "@/lib/constants";
import type { DeviceStatus } from "@/lib/types";
import { pluralise } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { useSelection } from "@/components/selection/selection-provider";
import { SelectionQueueDialog } from "@/components/selection/selection-queue-dialog";
import { BulkActionsMenu } from "@/components/selection/bulk-actions";

export function SelectionBar() {
  const selection = useSelection();
  const pathname = usePathname();
  const [queueOpen, setQueueOpen] = useState(false);

  // The scan page shows the queue inline; a floating bar there is redundant.
  if (selection.count === 0 || pathname.startsWith("/scan")) return null;

  const counts = selection.items.reduce<Record<string, number>>((acc, item) => {
    acc[item.status] = (acc[item.status] ?? 0) + 1;
    return acc;
  }, {});

  return (
    <>
      <div className="fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 p-2 shadow-[0_-2px_12px_rgb(0_0_0/0.08)] backdrop-blur supports-[backdrop-filter]:bg-background/90">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setQueueOpen(true)}
            className="flex min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-accent"
          >
            <ListChecks className="h-5 w-5 shrink-0" />
            <span className="min-w-0">
              <span className="block text-sm font-semibold">
                {pluralise(selection.count, "device")} queued
              </span>
              <span className="block truncate text-xs text-muted-foreground">
                {Object.entries(counts)
                  .map(([status, n]) => `${n} ${STATUS_LABEL[status as DeviceStatus]}`)
                  .join(" · ")}
              </span>
            </span>
            <ChevronUp className="h-4 w-4 shrink-0 opacity-50" />
          </button>

          <div className="ml-auto flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={selection.clear}
              className="gap-1.5 text-muted-foreground"
            >
              <Trash2 className="h-4 w-4" />
              <span className="hidden sm:inline">Clear</span>
            </Button>
            <BulkActionsMenu />
          </div>
        </div>
      </div>

      <SelectionQueueDialog open={queueOpen} onOpenChange={setQueueOpen} />
    </>
  );
}

export function QueueSummaryChips() {
  const selection = useSelection();
  if (selection.count === 0) return null;

  const counts = selection.items.reduce<Record<string, number>>((acc, item) => {
    acc[item.status] = (acc[item.status] ?? 0) + 1;
    return acc;
  }, {});

  return (
    <div className="flex flex-wrap gap-1.5">
      {Object.entries(counts).map(([status, n]) => (
        <span
          key={status}
          className="rounded-md border bg-muted px-2 py-0.5 text-xs text-muted-foreground"
        >
          {n} {STATUS_LABEL[status as DeviceStatus]}
        </span>
      ))}
    </div>
  );
}

export function ClearQueueButton() {
  const selection = useSelection();
  if (selection.count === 0) return null;
  return (
    <Button variant="ghost" size="sm" onClick={selection.clear} className="gap-1.5">
      <X className="h-4 w-4" />
      Clear queue
    </Button>
  );
}
