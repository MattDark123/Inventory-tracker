"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { GripVertical, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createRole, deleteRole, updateRole } from "@/server/actions/roles";

export type DeviceRole = {
  id: string;
  label: string;
  description: string | null;
  sort_order: number;
  is_active: boolean;
};

type FormValues = {
  label: string;
  description: string;
  sort_order: string;
  is_active: boolean;
};

const EMPTY: FormValues = { label: "", description: "", sort_order: "100", is_active: true };

export function RolesManager({ roles }: { roles: DeviceRole[] }) {
  const [editing, setEditing] = useState<DeviceRole | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<DeviceRole | null>(null);

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-3 space-y-0">
        <div>
          <CardTitle className="text-base">Device roles</CardTitle>
          <CardDescription>
            The roles offered when assigning a carer device. Staff can still type anything under
            &ldquo;Other&rdquo; — this list just sets the quick picks and the filter menu.
          </CardDescription>
        </div>
        <Button size="sm" onClick={() => setCreating(true)}>
          <Plus className="h-4 w-4" />
          Add role
        </Button>
      </CardHeader>

      <CardContent className="p-0">
        {roles.length === 0 ? (
          <p className="px-5 pb-5 text-sm text-muted-foreground">
            No roles configured. Add one, or leave this empty to fall back to the built-in list.
          </p>
        ) : (
          <ul className="divide-y border-t">
            {roles.map((role) => (
              <li key={role.id} className="flex items-center gap-3 px-5 py-2.5">
                <GripVertical className="h-4 w-4 shrink-0 text-muted-foreground/40" />
                <span className="w-10 shrink-0 text-xs tabular-nums text-muted-foreground">
                  {role.sort_order}
                </span>

                <div className="min-w-0 flex-1">
                  <p className="font-medium">{role.label}</p>
                  {role.description && (
                    <p className="truncate text-sm text-muted-foreground">{role.description}</p>
                  )}
                </div>

                {!role.is_active && <Badge variant="outline">Hidden</Badge>}

                <Button variant="ghost" size="sm" onClick={() => setEditing(role)}>
                  <Pencil className="h-3.5 w-3.5" />
                  Edit
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => setDeleting(role)}
                  aria-label={`Delete ${role.label}`}
                >
                  <Trash2 className="h-3.5 w-3.5 text-destructive" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>

      <RoleDialog
        key={editing?.id ?? "new"}
        open={creating || editing !== null}
        role={editing}
        onOpenChange={(open) => {
          if (!open) {
            setCreating(false);
            setEditing(null);
          }
        }}
      />

      <DeleteRoleDialog role={deleting} onClose={() => setDeleting(null)} />
    </Card>
  );
}

function RoleDialog({
  open,
  role,
  onOpenChange,
}: {
  open: boolean;
  role: DeviceRole | null;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [values, setValues] = useState<FormValues>(
    role
      ? {
          label: role.label,
          description: role.description ?? "",
          sort_order: String(role.sort_order),
          is_active: role.is_active,
        }
      : EMPTY,
  );
  const [pending, setPending] = useState(false);

  function set<K extends keyof FormValues>(key: K, value: FormValues[K]) {
    setValues((prev) => ({ ...prev, [key]: value }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);

    const payload = { ...values, sort_order: Number(values.sort_order) || 100 };
    const result = role ? await updateRole(role.id, payload) : await createRole(payload);
    setPending(false);

    if (!result.ok) {
      toast.error(result.error ?? "Could not save that role.");
      return;
    }

    toast.success(role ? "Role updated" : "Role added");
    onOpenChange(false);
    router.refresh();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="contents">
          <DialogHeader>
            <DialogTitle>{role ? `Edit ${role.label}` : "Add a role"}</DialogTitle>
            <DialogDescription>
              {role
                ? "Renaming a role also updates every device currently using it."
                : "This appears in the role dropdown for carer devices."}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="role-label">Role name</Label>
              <Input
                id="role-label"
                value={values.label}
                onChange={(e) => set("label", e.target.value)}
                placeholder="e.g. Physiotherapist"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="role-description">Description</Label>
              <Input
                id="role-description"
                value={values.description}
                onChange={(e) => set("description", e.target.value)}
                placeholder="Optional — shown beside the role in the picker"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="role-order">Sort order</Label>
              <Input
                id="role-order"
                type="number"
                min={0}
                max={9999}
                value={values.sort_order}
                onChange={(e) => set("sort_order", e.target.value)}
                className="w-28"
              />
              <p className="text-xs text-muted-foreground">
                Lower numbers appear first in the dropdown.
              </p>
            </div>

            <label className="flex items-start gap-2 rounded-lg border p-3 text-sm">
              <input
                type="checkbox"
                checked={values.is_active}
                onChange={(e) => set("is_active", e.target.checked)}
                className="mt-0.5 h-4 w-4"
              />
              <span>
                <span className="font-medium">Show in the dropdown</span>
                <span className="mt-0.5 block text-muted-foreground">
                  Untick to retire a role without touching the devices that already use it.
                </span>
              </span>
            </label>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending || !values.label.trim()}>
              {pending && <Loader2 className="h-4 w-4 animate-spin" />}
              {role ? "Save changes" : "Add role"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DeleteRoleDialog({ role, onClose }: { role: DeviceRole | null; onClose: () => void }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  return (
    <Dialog open={role !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete {role?.label}?</DialogTitle>
          <DialogDescription>
            Devices already set to this role keep the value — deleting only removes it from the
            dropdown. If you want it gone from the picker but preserved on the devices, unticking
            &ldquo;Show in the dropdown&rdquo; does the same thing more reversibly.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            disabled={pending}
            onClick={async () => {
              if (!role) return;
              setPending(true);
              const result = await deleteRole(role.id);
              setPending(false);

              if (!result.ok) {
                toast.error(result.error ?? "Could not delete that role.");
                return;
              }

              toast.success(
                result.inUse > 0
                  ? `Role deleted. ${result.inUse} device${result.inUse === 1 ? "" : "s"} kept the label.`
                  : "Role deleted",
              );
              onClose();
              router.refresh();
            }}
          >
            {pending && <Loader2 className="h-4 w-4 animate-spin" />}
            Delete role
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
