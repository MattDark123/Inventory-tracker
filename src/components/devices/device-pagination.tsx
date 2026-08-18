"use client";

import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react";
import { PAGE_SIZES } from "@/lib/constants";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useTableParams } from "@/components/devices/use-table-params";

export function DevicePagination({
  total,
  page,
  size,
}: {
  total: number;
  page: number;
  size: number;
}) {
  const { setParams } = useTableParams();
  const pageCount = Math.max(1, Math.ceil(total / size));
  const first = total === 0 ? 0 : (page - 1) * size + 1;
  const last = Math.min(page * size, total);

  function goTo(next: number) {
    const clamped = Math.min(Math.max(1, next), pageCount);
    setParams({ page: clamped === 1 ? null : String(clamped) }, { resetPage: false });
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-3 sm:px-4">
      <p className="text-sm text-muted-foreground">
        {total === 0
          ? "No devices"
          : `${first.toLocaleString("en-AU")}–${last.toLocaleString("en-AU")} of ${total.toLocaleString("en-AU")}`}
      </p>

      <div className="flex items-center gap-3">
        <div className="hidden items-center gap-2 sm:flex">
          <span className="text-sm text-muted-foreground">Rows</span>
          <Select
            value={String(size)}
            onValueChange={(v) => setParams({ size: v, page: null }, { resetPage: false })}
          >
            <SelectTrigger className="h-8 w-[4.5rem]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PAGE_SIZES.map((s) => (
                <SelectItem key={s} value={String(s)}>
                  {s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex items-center gap-1">
          <Button
            variant="outline"
            size="icon-sm"
            onClick={() => goTo(1)}
            disabled={page <= 1}
            aria-label="First page"
          >
            <ChevronsLeft className="h-4 w-4" />
          </Button>
          <Button
            variant="outline"
            size="icon-sm"
            onClick={() => goTo(page - 1)}
            disabled={page <= 1}
            aria-label="Previous page"
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>

          <span className="px-2 text-sm tabular-nums">
            {page} / {pageCount}
          </span>

          <Button
            variant="outline"
            size="icon-sm"
            onClick={() => goTo(page + 1)}
            disabled={page >= pageCount}
            aria-label="Next page"
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
          <Button
            variant="outline"
            size="icon-sm"
            onClick={() => goTo(pageCount)}
            disabled={page >= pageCount}
            aria-label="Last page"
          >
            <ChevronsRight className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}
