"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Search, X } from "lucide-react";
import { STATUS_LABEL, TYPE_LABEL } from "@/lib/constants";
import { pluralise } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { StatusBadge } from "@/components/devices/status-badge";
import { useSelection } from "@/components/selection/selection-provider";
import { BulkActionsMenu } from "@/components/selection/bulk-actions";

/**
 * The queue review step. Nothing is applied until the user has had a chance to
 * see exactly what is in the list and take anything out of it.
 */
export function SelectionQueueDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const selection = useSelection();
  const [term, setTerm] = useState("");

  const filtered = useMemo(() => {
    const needle = term.trim().toLowerCase();
    if (!needle) return selection.items;
    return selection.items.filter(
      (i) =>
        i.serial_number.toLowerCase().includes(needle) ||
        i.asset_tag?.toLowerCase().includes(needle) ||
        i.assigned_name?.toLowerCase().includes(needle),
    );
  }, [selection.items, term]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Selection queue</DialogTitle>
          <DialogDescription>
            {pluralise(selection.count, "device")} ready for a bulk action. Remove anything that
            shouldn&apos;t be included before you apply it.
          </DialogDescription>
        </DialogHeader>

        {selection.count > 8 && (
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={term}
              onChange={(e) => setTerm(e.target.value)}
              placeholder="Find in queue…"
              className="pl-8"
            />
          </div>
        )}

        <div className="-mx-1 max-h-[45svh] overflow-y-auto rounded-md border">
          {filtered.length === 0 ? (
            <p className="p-6 text-center text-sm text-muted-foreground">
              {selection.count === 0 ? "The queue is empty." : "Nothing in the queue matches that."}
            </p>
          ) : (
            <ul className="divide-y">
              {filtered.map((item) => (
                <li key={item.id} className="flex items-center gap-3 px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <Link
                      href={`/devices/${item.id}`}
                      onClick={() => onOpenChange(false)}
                      className="font-mono text-sm font-medium underline-offset-4 hover:underline"
                    >
                      {item.serial_number}
                    </Link>
                    <p className="truncate text-xs text-muted-foreground">
                      {TYPE_LABEL[item.device_type]}
                      {item.site_name ? ` · ${item.site_name}` : ""}
                      {item.assigned_name ? ` · ${item.assigned_name}` : ""}
                    </p>
                  </div>

                  <StatusBadge status={item.status} />

                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => selection.remove(item.id)}
                    aria-label={`Remove ${item.serial_number} from the queue`}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={selection.clear}
            disabled={selection.count === 0}
          >
            Clear queue
          </Button>
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Close
            </Button>
            <BulkActionsMenu onApplied={() => onOpenChange(false)} />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Compact inline version used on the scan page, where the queue is the page. */
export function SelectionQueueList() {
  const selection = useSelection();

  if (selection.count === 0) {
    return (
      <div className="rounded-lg border border-dashed p-8 text-center">
        <p className="text-sm font-medium">Nothing scanned yet</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Scanned devices build up here. Apply a bulk action once the queue looks right.
        </p>
      </div>
    );
  }

  return (
    <ul className="divide-y rounded-lg border">
      {/* Newest scan first: it's the one the user just did and needs to verify. */}
      {[...selection.items].reverse().map((item) => (
        <li key={item.id} className="flex items-center gap-3 px-3 py-2.5">
          <div className="min-w-0 flex-1">
            <p className="font-mono text-sm font-medium">{item.serial_number}</p>
            <p className="truncate text-xs text-muted-foreground">
              {TYPE_LABEL[item.device_type]}
              {item.site_name ? ` · ${item.site_name}` : ""}
              {item.assigned_name ? ` · ${item.assigned_name}` : ""}
            </p>
          </div>
          <span className="text-xs text-muted-foreground">{STATUS_LABEL[item.status]}</span>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => selection.remove(item.id)}
            aria-label={`Remove ${item.serial_number}`}
          >
            <X className="h-4 w-4" />
          </Button>
        </li>
      ))}
    </ul>
  );
}
