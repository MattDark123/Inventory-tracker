import { AlertTriangle } from "lucide-react";
import {
  CONDITION_LABEL,
  CONDITION_STYLE,
  STATUS_LABEL,
  STATUS_STYLE,
} from "@/lib/constants";
import type { DeviceCondition, DeviceStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

export function StatusBadge({
  status,
  overdue,
  className,
}: {
  status: DeviceStatus;
  overdue?: boolean;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap",
        STATUS_STYLE[status],
        className,
      )}
    >
      {overdue && <AlertTriangle className="h-3 w-3" />}
      {STATUS_LABEL[status]}
    </span>
  );
}

export function ConditionBadge({
  condition,
  className,
}: {
  condition: DeviceCondition;
  className?: string;
}) {
  // "Good" is the norm; badging it everywhere just adds noise.
  if (condition === "good") {
    return <span className={cn("text-xs text-muted-foreground", className)}>Good</span>;
  }
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap",
        CONDITION_STYLE[condition],
        className,
      )}
    >
      {CONDITION_LABEL[condition]}
    </span>
  );
}
