"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Building2, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { Site } from "@/lib/types";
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
import { createSite, deleteSite, updateSite } from "@/server/actions/sites";

type SiteFormValues = {
  name: string;
  code: string;
  address: string;
  contact_name: string;
  contact_phone: string;
  default_loan_days: string;
  is_active: boolean;
};

const EMPTY: SiteFormValues = {
  name: "",
  code: "",
  address: "",
  contact_name: "",
  contact_phone: "",
  default_loan_days: "",
  is_active: true,
};

export function SitesManager({
  sites,
  counts,
  isAdmin,
}: {
  sites: Site[];
  counts: Record<string, { total: number; overdue: number }>;
  isAdmin: boolean;
}) {
  const [editing, setEditing] = useState<Site | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<Site | null>(null);

  return (
    <div className="space-y-3">
      {isAdmin && (
        <div className="flex justify-end">
          <Button onClick={() => setCreating(true)} size="sm">
            <Plus className="h-4 w-4" />
            New site
          </Button>
        </div>
      )}

      {sites.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-2 p-10 text-center">
            <Building2 className="h-8 w-8 text-muted-foreground" />
            <p className="font-medium">No sites yet</p>
            <p className="text-sm text-muted-foreground">
              Add the aged care sites you ship devices to.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {sites.map((site) => {
            const count = counts[site.id] ?? { total: 0, overdue: 0 };
            return (
              <Card key={site.id} className={site.is_active ? undefined : "opacity-60"}>
                <CardContent className="space-y-2 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link
                        href={`/devices?site=${site.id}`}
                        className="font-medium underline-offset-4 hover:underline"
                      >
                        {site.name}
                      </Link>
                      {site.code && (
                        <span className="ml-2 font-mono text-xs text-muted-foreground">
                          {site.code}
                        </span>
                      )}
                    </div>
                    <div className="flex shrink-0 gap-1">
                      {site.is_office && <Badge variant="secondary">Office</Badge>}
                      {!site.is_active && <Badge variant="outline">Inactive</Badge>}
                    </div>
                  </div>

                  {site.address && (
                    <p className="text-sm text-muted-foreground">{site.address}</p>
                  )}
                  {(site.contact_name || site.contact_phone) && (
                    <p className="text-sm text-muted-foreground">
                      {[site.contact_name, site.contact_phone].filter(Boolean).join(" · ")}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-1 text-sm">
                    <span className="rounded-md bg-muted px-2 py-0.5 text-xs">
                      {count.total} {count.total === 1 ? "device" : "devices"}
                    </span>
                    {count.overdue > 0 && (
                      <Link
                        href={`/devices?site=${site.id}&overdue=1`}
                        className="rounded-md border border-destructive/40 bg-destructive/5 px-2 py-0.5 text-xs font-medium text-destructive"
                      >
                        {count.overdue} overdue
                      </Link>
                    )}
                    {site.default_loan_days && (
                      <span className="text-xs text-muted-foreground">
                        {site.default_loan_days}-day loan
                      </span>
                    )}
                  </div>

                  {isAdmin && (
                    <div className="flex gap-1 pt-1">
                      <Button variant="ghost" size="sm" onClick={() => setEditing(site)}>
                        <Pencil className="h-3.5 w-3.5" />
                        Edit
                      </Button>
                      {!site.is_office && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-destructive"
                          onClick={() => setDeleting(site)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete
                        </Button>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <SiteDialog
        key={editing?.id ?? "new"}
        open={creating || editing !== null}
        site={editing}
        onOpenChange={(open) => {
          if (!open) {
            setCreating(false);
            setEditing(null);
          }
        }}
      />

      <DeleteSiteDialog site={deleting} onOpenChange={() => setDeleting(null)} />
    </div>
  );
}

function SiteDialog({
  open,
  site,
  onOpenChange,
}: {
  open: boolean;
  site: Site | null;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [values, setValues] = useState<SiteFormValues>(
    site
      ? {
          name: site.name,
          code: site.code ?? "",
          address: site.address ?? "",
          contact_name: site.contact_name ?? "",
          contact_phone: site.contact_phone ?? "",
          default_loan_days: site.default_loan_days ? String(site.default_loan_days) : "",
          is_active: site.is_active,
        }
      : EMPTY,
  );
  const [pending, setPending] = useState(false);

  function set<K extends keyof SiteFormValues>(key: K, value: SiteFormValues[K]) {
    setValues((prev) => ({ ...prev, [key]: value }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);

    const payload = {
      ...values,
      default_loan_days: values.default_loan_days ? Number(values.default_loan_days) : null,
    };
    const result = site ? await updateSite(site.id, payload) : await createSite(payload);
    setPending(false);

    if (!result.ok) {
      toast.error(result.error ?? "Could not save that site.");
      return;
    }

    toast.success(site ? "Site updated" : "Site created");
    onOpenChange(false);
    router.refresh();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="contents">
          <DialogHeader>
            <DialogTitle>{site ? `Edit ${site.name}` : "New site"}</DialogTitle>
            <DialogDescription>
              {site?.is_office
                ? "This is the office — devices rest here between loans."
                : "Sites appear in the allocation dropdown and drive per-site reporting."}
            </DialogDescription>
          </DialogHeader>

          <div className="grid max-h-[60svh] gap-3 overflow-y-auto px-0.5 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="site-name">Name</Label>
              <Input
                id="site-name"
                value={values.name}
                onChange={(e) => set("name", e.target.value)}
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="site-code">Code</Label>
              <Input
                id="site-code"
                value={values.code}
                onChange={(e) => set("code", e.target.value)}
                placeholder="e.g. ASH"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="site-loan">Default loan days</Label>
              <Input
                id="site-loan"
                type="number"
                min={1}
                max={3650}
                value={values.default_loan_days}
                onChange={(e) => set("default_loan_days", e.target.value)}
                placeholder="Uses the global default"
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="site-address">Address</Label>
              <Input
                id="site-address"
                value={values.address}
                onChange={(e) => set("address", e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="site-contact">Contact name</Label>
              <Input
                id="site-contact"
                value={values.contact_name}
                onChange={(e) => set("contact_name", e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="site-phone">Contact phone</Label>
              <Input
                id="site-phone"
                value={values.contact_phone}
                onChange={(e) => set("contact_phone", e.target.value)}
              />
            </div>

            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input
                type="checkbox"
                checked={values.is_active}
                onChange={(e) => set("is_active", e.target.checked)}
                className="h-4 w-4"
              />
              Active — appears in the allocation dropdown
            </label>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending || !values.name.trim()}>
              {pending && <Loader2 className="h-4 w-4 animate-spin" />}
              {site ? "Save changes" : "Create site"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DeleteSiteDialog({
  site,
  onOpenChange,
}: {
  site: Site | null;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  return (
    <Dialog open={site !== null} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete {site?.name}?</DialogTitle>
          <DialogDescription>
            Sites holding devices can&apos;t be deleted. If this one is just no longer in use,
            deactivating it is safer — it keeps the history intact.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            disabled={pending}
            onClick={async () => {
              if (!site) return;
              setPending(true);
              const result = await deleteSite(site.id);
              setPending(false);

              if (!result.ok) {
                toast.error(result.error ?? "Could not delete that site.");
                return;
              }
              toast.success("Site deleted");
              onOpenChange(false);
              router.refresh();
            }}
          >
            {pending && <Loader2 className="h-4 w-4 animate-spin" />}
            Delete site
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
