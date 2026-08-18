"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Mail, UserPlus } from "lucide-react";
import { toast } from "sonner";
import type { Profile } from "@/lib/types";
import { formatDate, initials } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { inviteUser, setUserActive, setUserRole } from "@/server/actions/users";

export function UsersManager({
  users,
  currentUserId,
}: {
  users: Profile[];
  currentUserId: string;
}) {
  const router = useRouter();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function changeRole(user: Profile, role: "admin" | "standard") {
    setBusyId(user.id);
    const result = await setUserRole(user.id, role);
    setBusyId(null);

    if (!result.ok) {
      toast.error(result.error ?? "Could not change that role.");
      return;
    }
    toast.success(`${user.full_name || user.email} is now ${role}`);
    router.refresh();
  }

  async function toggleActive(user: Profile) {
    setBusyId(user.id);
    const result = await setUserActive(user.id, !user.is_active);
    setBusyId(null);

    if (!result.ok) {
      toast.error(result.error ?? "Could not update that user.");
      return;
    }
    toast.success(user.is_active ? "Access switched off" : "Access restored");
    router.refresh();
  }

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <Button size="sm" onClick={() => setInviteOpen(true)}>
          <UserPlus className="h-4 w-4" />
          Invite user
        </Button>
      </div>

      <Card>
        <CardContent className="p-0">
          <ul className="divide-y">
            {users.map((user) => (
              <li key={user.id} className="flex flex-wrap items-center gap-3 p-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-secondary text-sm font-semibold">
                  {initials(user.full_name, user.email)}
                </span>

                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">
                    {user.full_name || user.email}
                    {user.id === currentUserId && (
                      <span className="ml-2 text-xs font-normal text-muted-foreground">you</span>
                    )}
                  </p>
                  <p className="truncate text-sm text-muted-foreground">{user.email}</p>
                </div>

                {!user.is_active && <Badge variant="outline">Deactivated</Badge>}

                <span className="hidden text-xs text-muted-foreground sm:inline">
                  Added {formatDate(user.created_at)}
                </span>

                <Select
                  value={user.role}
                  onValueChange={(v) => changeRole(user, v as "admin" | "standard")}
                  disabled={busyId === user.id || user.id === currentUserId}
                >
                  <SelectTrigger className="h-8 w-32">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="standard">Standard</SelectItem>
                    <SelectItem value="admin">Admin</SelectItem>
                  </SelectContent>
                </Select>

                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busyId === user.id || user.id === currentUserId}
                  onClick={() => toggleActive(user)}
                >
                  {busyId === user.id && <Loader2 className="h-4 w-4 animate-spin" />}
                  {user.is_active ? "Deactivate" : "Reactivate"}
                </Button>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <InviteDialog open={inviteOpen} onOpenChange={setInviteOpen} />
    </div>
  );
}

function InviteDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [role, setRole] = useState<"admin" | "standard">("standard");
  const [pending, setPending] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    const result = await inviteUser({ email, fullName, role });
    setPending(false);

    if (!result.ok) {
      toast.error(result.error ?? "Could not send that invite.");
      return;
    }

    toast.success(`Invite sent to ${email}`);
    setEmail("");
    setFullName("");
    setRole("standard");
    onOpenChange(false);
    router.refresh();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="contents">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Mail className="h-5 w-5" />
              Invite a user
            </DialogTitle>
            <DialogDescription>
              They&apos;ll get an email with a link to set their password and sign in.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="invite-email">Email</Label>
              <Input
                id="invite-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                placeholder="name@example.com"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="invite-name">Full name</Label>
              <Input
                id="invite-name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Optional"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="invite-role">Role</Label>
              <Select value={role} onValueChange={(v) => setRole(v as "admin" | "standard")}>
                <SelectTrigger id="invite-role">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="standard">Standard — runs the device workflow</SelectItem>
                  <SelectItem value="admin">Admin — also manages users and settings</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending || !email.trim()}>
              {pending && <Loader2 className="h-4 w-4 animate-spin" />}
              Send invite
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
