"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  CalendarClock,
  History,
  Loader2,
  MessageSquare,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { HISTORY_LABEL, STATUS_LABEL, TYPE_LABEL } from "@/lib/constants";
import type { DeviceHistoryRow, DeviceNote, DeviceRow } from "@/lib/types";
import { cn, formatDate, formatDateTime, isOverdue, relativeDays } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { StatusBadge, ConditionBadge } from "@/components/devices/status-badge";
import {
  DeviceFormFields,
  type DeviceFormValues,
} from "@/components/devices/device-form-fields";
import { useSelection } from "@/components/selection/selection-provider";
import { toSelected } from "@/components/devices/device-table";
import { addDeviceNote, deleteDevices, updateDevice } from "@/server/actions/devices";

export function DeviceDetail({
  device,
  notes,
  history,
  canDelete,
}: {
  device: DeviceRow;
  notes: DeviceNote[];
  history: DeviceHistoryRow[];
  canDelete: boolean;
}) {
  const router = useRouter();
  const selection = useSelection();
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const overdue = isOverdue(device.expected_return_date, device.status);
  const queued = selection.has(device.id);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-mono text-2xl font-semibold tracking-tight">
              {device.serial_number}
            </h1>
            <StatusBadge status={device.status} overdue={overdue} />
            <ConditionBadge condition={device.condition} />
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {TYPE_LABEL[device.device_type]} device
            {device.role ? ` · ${device.role}` : ""}
            {device.hardware_model ? ` · ${device.hardware_model}` : ""}
            {device.site ? ` · ${device.site.name}` : ""}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant={queued ? "secondary" : "outline"}
            size="sm"
            onClick={() =>
              queued ? selection.remove(device.id) : selection.add(toSelected(device))
            }
          >
            {queued ? "In queue" : "Add to queue"}
          </Button>
          <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
            <Pencil className="h-4 w-4" />
            Edit
          </Button>
          {canDelete && (
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => setDeleteOpen(true)}
              aria-label="Delete device"
            >
              <Trash2 className="h-4 w-4 text-destructive" />
            </Button>
          )}
        </div>
      </div>

      {overdue && (
        <div className="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm">
          <CalendarClock className="h-4 w-4 shrink-0 text-destructive" />
          <span>
            Overdue — was expected back {formatDate(device.expected_return_date)} (
            {relativeDays(device.expected_return_date)}).
          </span>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <div className="space-y-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Details</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
              <Field label="Asset tag / barcode ID" value={device.asset_tag} mono />
              <Field label="Device type" value={TYPE_LABEL[device.device_type]} />
              <Field label="Role" value={device.role} />
              <Field label="Assigned name" value={device.assigned_name} />
              <Field label="Site / location" value={device.site?.name} />
              <Field label="Status" value={STATUS_LABEL[device.status]} />
              <Field label="Model" value={device.hardware_model} />
              <Field label="Last updated" value={formatDateTime(device.updated_at)} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Loan cycle</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
              <Field label="Date allocated" value={formatDate(device.date_allocated)} />
              <Field label="Date shipped" value={formatDate(device.date_shipped)} />
              <Field
                label="Expected return"
                value={formatDate(device.expected_return_date)}
                tone={overdue ? "destructive" : undefined}
              />
              <Field label="Date returned" value={formatDate(device.date_returned)} />
              <Field label="Date receipted" value={formatDate(device.date_receipted)} />
            </CardContent>
          </Card>

          <Tabs defaultValue="notes">
            <TabsList>
              <TabsTrigger value="notes">
                <MessageSquare className="h-4 w-4" />
                Notes
                {notes.length > 0 && (
                  <span className="ml-1 rounded bg-muted px-1.5 text-xs">{notes.length}</span>
                )}
              </TabsTrigger>
              <TabsTrigger value="history">
                <History className="h-4 w-4" />
                History
              </TabsTrigger>
            </TabsList>

            <TabsContent value="notes">
              <NotesPanel deviceId={device.id} notes={notes} />
            </TabsContent>

            <TabsContent value="history">
              <HistoryPanel history={history} />
            </TabsContent>
          </Tabs>
        </div>

        <Card className="h-fit">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Where it&apos;s been</CardTitle>
          </CardHeader>
          <CardContent>
            <LoanTimeline history={history} />
          </CardContent>
        </Card>
      </div>

      <EditDeviceDialog device={device} open={editOpen} onOpenChange={setEditOpen} />

      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete {device.serial_number}?</DialogTitle>
            <DialogDescription>
              This permanently removes the device and its entire history. Marking it Lost/Missing is
              usually the better option — it keeps the audit trail.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={async () => {
                const result = await deleteDevices([device.id]);
                if (!result.ok) {
                  toast.error(result.error ?? "Could not delete that device.");
                  return;
                }
                toast.success("Device deleted");
                router.push("/devices");
              }}
            >
              Delete permanently
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Field({
  label,
  value,
  mono,
  tone,
}: {
  label: string;
  value?: string | null;
  mono?: boolean;
  tone?: "destructive";
}) {
  return (
    <div>
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd
        className={cn(
          "mt-0.5 text-sm",
          mono && "font-mono",
          tone === "destructive" && "font-medium text-destructive",
          !value && "text-muted-foreground",
        )}
      >
        {value || "—"}
      </dd>
    </div>
  );
}

function NotesPanel({ deviceId, notes }: { deviceId: string; notes: DeviceNote[] }) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [pending, setPending] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!body.trim()) return;

    setPending(true);
    const result = await addDeviceNote({ deviceId, body });
    setPending(false);

    if (!result.ok) {
      toast.error(result.error ?? "Could not add that note.");
      return;
    }
    setBody("");
    toast.success("Note added");
    router.refresh();
  }

  return (
    <div className="space-y-4">
      <form onSubmit={submit} className="space-y-2">
        <Textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Add a note — screen cracked, charger missing, returned early…"
          rows={3}
        />
        <div className="flex justify-end">
          <Button type="submit" size="sm" disabled={pending || !body.trim()}>
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            Add note
          </Button>
        </div>
      </form>

      <Separator />

      {notes.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">
          No notes yet. Notes stack up as a log — nothing is ever overwritten.
        </p>
      ) : (
        <ol className="space-y-3">
          {notes.map((note) => (
            <li key={note.id} className="rounded-lg border p-3">
              <p className="whitespace-pre-wrap text-sm">{note.body}</p>
              <p className="mt-1.5 text-xs text-muted-foreground">
                {note.author?.full_name || note.author?.email || "Unknown user"} ·{" "}
                {formatDateTime(note.created_at)}
              </p>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function HistoryPanel({ history }: { history: DeviceHistoryRow[] }) {
  if (history.length === 0) {
    return <p className="py-6 text-center text-sm text-muted-foreground">No history recorded.</p>;
  }

  return (
    <ol className="space-y-2">
      {history.map((entry) => (
        <li key={entry.id} className="flex gap-3 rounded-lg border p-3">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">{HISTORY_LABEL[entry.event_type]}</p>

            {entry.from_status && entry.to_status && (
              <p className="mt-0.5 text-xs text-muted-foreground">
                {STATUS_LABEL[entry.from_status]} → {STATUS_LABEL[entry.to_status]}
                {entry.to_site?.name && entry.from_site?.name !== entry.to_site?.name
                  ? ` · ${entry.to_site.name}`
                  : ""}
              </p>
            )}

            {entry.detail && (
              <p className="mt-1 whitespace-pre-wrap text-xs text-muted-foreground">
                {entry.detail}
              </p>
            )}

            {entry.changes && Object.keys(entry.changes).length > 0 && (
              <ul className="mt-1 space-y-0.5">
                {Object.entries(entry.changes)
                  .filter(([field]) => field !== "latest_note")
                  .map(([field, change]) => (
                    <li key={field} className="text-xs text-muted-foreground">
                      <span className="font-medium">{humanField(field)}</span>{" "}
                      {formatValue(change.from)} → {formatValue(change.to)}
                    </li>
                  ))}
              </ul>
            )}

            <p className="mt-1.5 text-xs text-muted-foreground">
              {entry.actor?.full_name || entry.actor?.email || "System"} ·{" "}
              {formatDateTime(entry.created_at)}
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}

/** Condensed view of completed loans, built from the history rows. */
function LoanTimeline({ history }: { history: DeviceHistoryRow[] }) {
  const moves = history.filter((h) =>
    ["allocated", "shipped", "returned", "receipted"].includes(h.event_type),
  );

  if (moves.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        This device hasn&apos;t been out to a site yet.
      </p>
    );
  }

  return (
    <ol className="relative space-y-3 border-l pl-4">
      {moves.slice(0, 20).map((entry) => (
        <li key={entry.id} className="relative">
          <span className="absolute -left-[1.32rem] top-1.5 h-2 w-2 rounded-full bg-border ring-4 ring-background" />
          <p className="text-sm">
            {HISTORY_LABEL[entry.event_type]}
            {entry.to_site?.name && (
              <span className="text-muted-foreground"> · {entry.to_site.name}</span>
            )}
          </p>
          <p className="text-xs text-muted-foreground">{formatDateTime(entry.created_at)}</p>
        </li>
      ))}
      {moves.length > 20 && (
        <li className="text-xs text-muted-foreground">
          + {moves.length - 20} earlier movements in the History tab
        </li>
      )}
    </ol>
  );
}

function EditDeviceDialog({
  device,
  open,
  onOpenChange,
}: {
  device: DeviceRow;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [values, setValues] = useState<DeviceFormValues>({
    serial_number: device.serial_number,
    asset_tag: device.asset_tag ?? "",
    device_type: device.device_type,
    role: device.role ?? "",
    assigned_name: device.assigned_name ?? "",
    condition: device.condition,
    hardware_model: device.hardware_model ?? "",
  });
  const [pending, setPending] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    const result = await updateDevice(device.id, values);
    setPending(false);

    if (!result.ok) {
      toast.error(result.error ?? "Could not save those changes.");
      return;
    }
    toast.success("Device updated");
    onOpenChange(false);
    router.refresh();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <form onSubmit={submit} className="contents">
          <DialogHeader>
            <DialogTitle>Edit {device.serial_number}</DialogTitle>
            <DialogDescription>
              Every change is recorded against this device&apos;s history. Status and site are
              changed through the workflow actions, not here.
            </DialogDescription>
          </DialogHeader>

          <div className="max-h-[60svh] overflow-y-auto px-0.5">
            <DeviceFormFields values={values} onChange={setValues} idPrefix="edit" />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="h-4 w-4 animate-spin" />}
              Save changes
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const FIELD_LABELS: Record<string, string> = {
  serial_number: "Serial number",
  asset_tag: "Asset tag",
  device_type: "Device type",
  role: "Role",
  assigned_name: "Assigned name",
  site_id: "Site",
  status: "Status",
  condition: "Condition",
  hardware_model: "Model",
  date_allocated: "Date allocated",
  date_shipped: "Date shipped",
  expected_return_date: "Expected return",
  date_returned: "Date returned",
  date_receipted: "Date receipted",
};

function humanField(field: string) {
  return FIELD_LABELS[field] ?? field.replace(/_/g, " ");
}

function formatValue(value: unknown) {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value)) return formatDate(value);
  return String(value);
}
