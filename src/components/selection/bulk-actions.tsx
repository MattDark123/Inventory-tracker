"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  ChevronDown,
  Inbox,
  Loader2,
  MessageSquarePlus,
  Send,
  Undo2,
  UserPen,
} from "lucide-react";
import { toast } from "sonner";
import { ALLOWED_FROM, CONDITIONS, STATUS_LABEL } from "@/lib/constants";
import type { Site } from "@/lib/types";
import { createClient } from "@/lib/supabase/client";
import { pluralise } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useSelection } from "@/components/selection/selection-provider";
import {
  addNoteToDevices,
  allocateDevices,
  receiptDevices,
  returnDevices,
  setAssignedName,
  shipDevices,
  unallocateDevices,
  type ActionResult,
} from "@/server/actions/devices";

type ActionKey = "allocate" | "ship" | "return" | "receipt" | "unallocate" | "assign" | "note";

const ACTION_META: Record<
  ActionKey,
  { label: string; icon: typeof Send; description: string }
> = {
  allocate: {
    label: "Allocate to site",
    icon: Building2,
    description: "Assign these devices to a site ahead of shipment.",
  },
  ship: {
    label: "Mark as shipped",
    icon: Send,
    description: "Record that these devices have left the office. Sets the expected return date.",
  },
  return: {
    label: "Mark as returned",
    icon: Undo2,
    description: "Record that the site has sent these devices back.",
  },
  receipt: {
    label: "Receipt into stock",
    icon: Inbox,
    description: "Confirm these devices are physically back and ready to reallocate.",
  },
  unallocate: {
    label: "Cancel allocation",
    icon: Undo2,
    description: "Send these back to office stock without shipping them.",
  },
  assign: {
    label: "Set assigned name",
    icon: UserPen,
    description: "Set or clear who these devices are allocated to.",
  },
  note: {
    label: "Add a note",
    icon: MessageSquarePlus,
    description: "Append the same timestamped note to every device in the queue.",
  },
};

export function BulkActionsMenu({ onApplied }: { onApplied?: () => void }) {
  const selection = useSelection();
  const [action, setAction] = useState<ActionKey | null>(null);

  if (selection.count === 0) return null;

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="sm" className="gap-1.5">
            Actions
            <ChevronDown className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuLabel>Apply to {pluralise(selection.count, "device")}</DropdownMenuLabel>
          <DropdownMenuSeparator />
          {(["allocate", "ship", "return", "receipt"] as ActionKey[]).map((key) => {
            const meta = ACTION_META[key];
            return (
              <DropdownMenuItem key={key} onSelect={() => setAction(key)}>
                <meta.icon className="h-4 w-4" />
                {meta.label}
              </DropdownMenuItem>
            );
          })}
          <DropdownMenuSeparator />
          {(["unallocate", "assign", "note"] as ActionKey[]).map((key) => {
            const meta = ACTION_META[key];
            return (
              <DropdownMenuItem key={key} onSelect={() => setAction(key)}>
                <meta.icon className="h-4 w-4" />
                {meta.label}
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>

      {/* Keyed by action so each dialog opens with genuinely fresh form state,
          rather than being reset by an effect after it has already rendered. */}
      <BulkActionDialog
        key={action ?? "closed"}
        action={action}
        onClose={(applied) => {
          setAction(null);
          if (applied) onApplied?.();
        }}
      />
    </>
  );
}

function BulkActionDialog({
  action,
  onClose,
}: {
  action: ActionKey | null;
  onClose: (applied: boolean) => void;
}) {
  const selection = useSelection();
  const router = useRouter();

  const [sites, setSites] = useState<Site[]>([]);
  const [siteId, setSiteId] = useState("");
  const [assignedName, setAssignedNameValue] = useState("");
  const [loanDays, setLoanDays] = useState("");
  const [condition, setCondition] = useState("");
  const [note, setNote] = useState("");
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<ActionResult | null>(null);

  const open = action !== null;

  // Sites are only needed for the allocate dialog, so fetch them lazily.
  useEffect(() => {
    if (action !== "allocate") return;
    let cancelled = false;
    (async () => {
      const supabase = createClient();
      const { data } = await supabase
        .from("sites")
        .select("*")
        .eq("is_active", true)
        .eq("is_office", false)
        .order("name");
      if (!cancelled) setSites((data ?? []) as Site[]);
    })();
    return () => {
      cancelled = true;
    };
  }, [action]);

  /**
   * Eligibility is checked here purely so the user sees the problem before
   * committing. The database enforces the same rules regardless.
   */
  const eligibility = useMemo(() => {
    if (!action || action === "assign" || action === "note") {
      return { eligible: selection.items, blocked: [] };
    }
    const allowed = ALLOWED_FROM[action as keyof typeof ALLOWED_FROM];
    return {
      eligible: selection.items.filter((i) => allowed.includes(i.status)),
      blocked: selection.items.filter((i) => !allowed.includes(i.status)),
    };
  }, [action, selection.items]);

  if (!action) return null;

  const meta = ACTION_META[action];
  const deviceIds = eligibility.eligible.map((i) => i.id);

  async function apply() {
    if (deviceIds.length === 0) return;
    setPending(true);

    let res: ActionResult;
    switch (action) {
      case "allocate":
        res = await allocateDevices({
          deviceIds,
          siteId,
          assignedName: assignedName || undefined,
        });
        break;
      case "ship":
        res = await shipDevices({
          deviceIds,
          loanDays: loanDays ? Number(loanDays) : null,
        });
        break;
      case "return":
        res = await returnDevices({ deviceIds });
        break;
      case "receipt":
        res = await receiptDevices({ deviceIds, condition: condition || null });
        break;
      case "unallocate":
        res = await unallocateDevices({ deviceIds });
        break;
      case "assign":
        res = await setAssignedName({ deviceIds, name: assignedName });
        break;
      case "note": {
        const noteRes = await addNoteToDevices({ deviceIds, body: note });
        res = noteRes.ok
          ? {
              ok: true,
              succeeded: deviceIds.map((id) => ({
                device_id: id,
                serial_number: "",
                ok: true,
                message: null,
              })),
              failed: [],
            }
          : { ok: false, succeeded: [], failed: [], error: noteRes.error };
        break;
      }
      default:
        res = { ok: false, succeeded: [], failed: [], error: "Unknown action." };
    }

    setPending(false);
    setResult(res);

    if (res.error) {
      toast.error(res.error);
      return;
    }

    if (res.succeeded.length > 0) {
      toast.success(`${meta.label}: ${pluralise(res.succeeded.length, "device")} updated`);
      // Devices that moved on are no longer relevant to the queue.
      selection.removeMany(res.succeeded.map((r) => r.device_id));
      router.refresh();
    }

    if (res.failed.length === 0) {
      onClose(true);
      resetForm();
    }
  }

  function resetForm() {
    setSiteId("");
    setAssignedNameValue("");
    setLoanDays("");
    setCondition("");
    setNote("");
  }

  const canApply =
    deviceIds.length > 0 &&
    !pending &&
    (action !== "allocate" || Boolean(siteId)) &&
    (action !== "note" || note.trim().length > 0);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          onClose(false);
          resetForm();
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <meta.icon className="h-5 w-5" />
            {meta.label}
          </DialogTitle>
          <DialogDescription>{meta.description}</DialogDescription>
        </DialogHeader>

        {result && result.failed.length > 0 ? (
          <FailureReport result={result} />
        ) : (
          <div className="space-y-4">
            <div className="rounded-lg border bg-muted/40 p-3">
              <p className="text-sm">
                <span className="font-semibold">{eligibility.eligible.length}</span> of{" "}
                {selection.count} queued {selection.count === 1 ? "device is" : "devices are"}{" "}
                eligible.
              </p>

              {eligibility.blocked.length > 0 && (
                <div className="mt-2 flex items-start gap-2 text-sm text-muted-foreground">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <div>
                    <p>
                      {pluralise(eligibility.blocked.length, "device")} will be skipped because of
                      their current status:
                    </p>
                    <p className="mt-1 text-xs">
                      {Object.entries(
                        eligibility.blocked.reduce<Record<string, number>>((acc, i) => {
                          acc[i.status] = (acc[i.status] ?? 0) + 1;
                          return acc;
                        }, {}),
                      )
                        .map(([status, n]) => `${n} ${STATUS_LABEL[status as never]}`)
                        .join(", ")}
                    </p>
                  </div>
                </div>
              )}
            </div>

            {action === "allocate" && (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="site">Site</Label>
                  <Select value={siteId} onValueChange={setSiteId}>
                    <SelectTrigger id="site">
                      <SelectValue placeholder="Choose a site…" />
                    </SelectTrigger>
                    <SelectContent>
                      {sites.length === 0 ? (
                        <div className="px-2 py-4 text-center text-sm text-muted-foreground">
                          No active sites yet. Add one on the Sites screen.
                        </div>
                      ) : (
                        sites.map((s) => (
                          <SelectItem key={s.id} value={s.id}>
                            {s.name}
                            {s.code ? ` (${s.code})` : ""}
                          </SelectItem>
                        ))
                      )}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="assigned">Assigned name (optional)</Label>
                  <Input
                    id="assigned"
                    value={assignedName}
                    onChange={(e) => setAssignedNameValue(e.target.value)}
                    placeholder="Leave blank to keep existing names"
                  />
                </div>
              </>
            )}

            {action === "ship" && (
              <div className="space-y-1.5">
                <Label htmlFor="loan">Loan period in days (optional)</Label>
                <Input
                  id="loan"
                  type="number"
                  min={1}
                  max={3650}
                  value={loanDays}
                  onChange={(e) => setLoanDays(e.target.value)}
                  placeholder="Uses the site's default, otherwise 30"
                />
                <p className="text-xs text-muted-foreground">
                  The expected return date is today plus this many days.
                </p>
              </div>
            )}

            {action === "receipt" && (
              <div className="space-y-1.5">
                <Label htmlFor="condition">Set condition (optional)</Label>
                <Select value={condition} onValueChange={setCondition}>
                  <SelectTrigger id="condition">
                    <SelectValue placeholder="Leave each device's condition unchanged" />
                  </SelectTrigger>
                  <SelectContent>
                    {CONDITIONS.map((c) => (
                      <SelectItem key={c.value} value={c.value}>
                        {c.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  Receipting clears the assigned name and returns each device to office stock.
                </p>
              </div>
            )}

            {action === "assign" && (
              <div className="space-y-1.5">
                <Label htmlFor="assign-name">Assigned name</Label>
                <Input
                  id="assign-name"
                  value={assignedName}
                  onChange={(e) => setAssignedNameValue(e.target.value)}
                  placeholder="Leave blank to clear the name"
                />
              </div>
            )}

            {action === "note" && (
              <div className="space-y-1.5">
                <Label htmlFor="note">Note</Label>
                <Textarea
                  id="note"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="e.g. Charger missing from returned box"
                  rows={4}
                />
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          {result && result.failed.length > 0 ? (
            <Button
              onClick={() => {
                onClose(true);
                resetForm();
              }}
            >
              Done
            </Button>
          ) : (
            <>
              <Button
                variant="outline"
                onClick={() => {
                  onClose(false);
                  resetForm();
                }}
              >
                Cancel
              </Button>
              <Button onClick={apply} disabled={!canApply}>
                {pending && <Loader2 className="h-4 w-4 animate-spin" />}
                {meta.label}
                {deviceIds.length > 0 && ` (${deviceIds.length})`}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Partial success is normal in bulk work; show exactly what didn't apply. */
function FailureReport({ result }: { result: ActionResult }) {
  return (
    <div className="space-y-3">
      {result.succeeded.length > 0 && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm dark:border-emerald-900 dark:bg-emerald-950">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{pluralise(result.succeeded.length, "device")} updated successfully.</span>
        </div>
      )}

      <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 dark:border-amber-900 dark:bg-amber-950">
        <div className="flex items-center gap-2 text-sm font-medium">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
          {pluralise(result.failed.length, "device")} could not be updated
        </div>
        <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto text-sm">
          {result.failed.map((f) => (
            <li key={f.device_id} className="flex gap-2">
              <span className="font-mono font-medium">{f.serial_number}</span>
              <span className="text-muted-foreground">{f.message}</span>
            </li>
          ))}
        </ul>
      </div>

      <p className="text-xs text-muted-foreground">
        These devices are still in the queue so you can deal with them separately.
      </p>
    </div>
  );
}
