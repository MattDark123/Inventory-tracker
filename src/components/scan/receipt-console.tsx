"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Inbox,
  Loader2,
  PackageCheck,
  Search,
} from "lucide-react";
import { toast } from "sonner";
import { CONDITIONS, STATUS_LABEL } from "@/lib/constants";
import type { OutstandingDevice, Site } from "@/lib/types";
import { cn, formatDate, pluralise } from "@/lib/utils";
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
import { CameraScanner } from "@/components/scan/camera-scanner";
import {
  useScanCapture,
  useScanDeduper,
  useScanFeedback,
} from "@/components/scan/use-scan-capture";
import {
  flagMissingDevices,
  getOutstandingAtSite,
  receiptDevices,
} from "@/server/actions/devices";

/**
 * Receipting reconciles a physical box against what the system thinks is out
 * at a site. Anything on the expected list that never gets scanned is shown as
 * outstanding rather than being quietly forgotten.
 */
export function ReceiptConsole({ sites }: { sites: Site[] }) {
  const router = useRouter();
  const dedupe = useScanDeduper();
  const feedback = useScanFeedback();

  const [siteId, setSiteId] = useState("");
  // useTransition supplies the pending flag, so loading state is never set
  // synchronously inside the effect that triggers the fetch.
  const [loading, startLoading] = useTransition();
  const [expected, setExpected] = useState<OutstandingDevice[]>([]);
  const [scannedIds, setScannedIds] = useState<Set<string>>(new Set());
  const [unexpected, setUnexpected] = useState<string[]>([]);
  const [cameraActive, setCameraActive] = useState(false);
  const [manual, setManual] = useState("");
  const [term, setTerm] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [missingOpen, setMissingOpen] = useState(false);
  const [condition, setCondition] = useState("");
  const [markLost, setMarkLost] = useState(false);
  const [pending, setPending] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const site = sites.find((s) => s.id === siteId);

  const loadSite = useCallback((id: string) => {
    startLoading(async () => {
      if (!id) {
        setExpected([]);
        return;
      }
      const result = await getOutstandingAtSite(id);

      if (!result.ok) {
        toast.error(result.error ?? "Could not load that site.");
        return;
      }
      setExpected(result.devices);
      setScannedIds(new Set());
      setUnexpected([]);
    });
  }, []);

  useEffect(() => {
    loadSite(siteId);
  }, [siteId, loadSite]);

  const byCode = useMemo(() => {
    const map = new Map<string, OutstandingDevice>();
    for (const d of expected) {
      map.set(d.serial_number.toLowerCase(), d);
      if (d.asset_tag) map.set(d.asset_tag.toLowerCase(), d);
    }
    return map;
  }, [expected]);

  const handleCode = useCallback(
    (rawCode: string) => {
      const code = rawCode.trim();
      if (!code || !siteId) return;
      if (!dedupe(code)) return;

      const match = byCode.get(code.toLowerCase());

      if (!match) {
        // Either the wrong site's device or an unknown label. Either way the
        // operator needs to see it rather than have the scan vanish.
        feedback("error");
        setUnexpected((prev) => (prev.includes(code) ? prev : [code, ...prev]));
        return;
      }

      setScannedIds((prev) => {
        if (prev.has(match.device_id)) return prev;
        const next = new Set(prev);
        next.add(match.device_id);
        return next;
      });
      feedback("success");
    },
    [byCode, dedupe, feedback, siteId],
  );

  useScanCapture({ onScan: handleCode, enabled: Boolean(siteId) });

  useEffect(() => {
    if (!siteId) return;
    const input = inputRef.current;
    input?.focus();
    const interval = setInterval(() => {
      const active = document.activeElement;
      if (active && active !== document.body && active !== input) return;
      input?.focus();
    }, 1500);
    return () => clearInterval(interval);
  }, [siteId]);

  const scanned = expected.filter((d) => scannedIds.has(d.device_id));
  const missing = expected.filter((d) => !scannedIds.has(d.device_id));

  const visibleMissing = useMemo(() => {
    const needle = term.trim().toLowerCase();
    if (!needle) return missing;
    return missing.filter(
      (d) =>
        d.serial_number.toLowerCase().includes(needle) ||
        d.asset_tag?.toLowerCase().includes(needle) ||
        d.assigned_name?.toLowerCase().includes(needle),
    );
  }, [missing, term]);

  async function confirmReceipt() {
    setPending(true);
    const result = await receiptDevices({
      deviceIds: scanned.map((d) => d.device_id),
      condition: condition || null,
    });
    setPending(false);

    if (result.error) {
      toast.error(result.error);
      return;
    }

    toast.success(`${pluralise(result.succeeded.length, "device")} receipted into stock`);
    if (result.failed.length > 0) {
      toast.warning(`${pluralise(result.failed.length, "device")} could not be receipted`);
    }

    setConfirmOpen(false);
    setCondition("");
    loadSite(siteId);
    router.refresh();
  }

  async function confirmMissing() {
    setPending(true);
    const result = await flagMissingDevices({
      deviceIds: missing.map((d) => d.device_id),
      siteName: site?.name ?? "site",
      markLost,
    });
    setPending(false);

    if (!result.ok) {
      toast.error(result.error ?? "Could not flag those devices.");
      return;
    }

    toast.success(`${pluralise(result.count, "device")} flagged as not received`);
    setMissingOpen(false);
    setMarkLost(false);
    loadSite(siteId);
    router.refresh();
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-[minmax(0,20rem)_1fr] sm:items-end">
        <div className="space-y-1.5">
          <Label htmlFor="receipt-site">Receipting from</Label>
          <Select value={siteId} onValueChange={setSiteId}>
            <SelectTrigger id="receipt-site">
              <SelectValue placeholder="Choose a site…" />
            </SelectTrigger>
            <SelectContent>
              {sites.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {siteId && (
          <div className="flex flex-wrap gap-2 text-sm">
            <Stat label="Expected" value={expected.length} />
            <Stat label="Scanned" value={scanned.length} tone="success" />
            <Stat label="Not scanned" value={missing.length} tone={missing.length ? "warn" : undefined} />
            {unexpected.length > 0 && (
              <Stat label="Unrecognised" value={unexpected.length} tone="error" />
            )}
          </div>
        )}
      </div>

      {!siteId ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-2 p-10 text-center">
            <Inbox className="h-8 w-8 text-muted-foreground" />
            <p className="font-medium">Pick a site to start receipting</p>
            <p className="max-w-md text-sm text-muted-foreground">
              You&apos;ll get the list of every device still out at that site. Scan the box in, and
              anything left unscanned is flagged rather than silently forgotten.
            </p>
          </CardContent>
        </Card>
      ) : loading ? (
        <div className="flex items-center justify-center gap-2 p-10 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading devices at {site?.name}…
        </div>
      ) : expected.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-2 p-10 text-center">
            <CheckCircle2 className="h-8 w-8 text-emerald-600" />
            <p className="font-medium">Nothing outstanding at {site?.name}</p>
            <p className="text-sm text-muted-foreground">
              Every device allocated to this site has already been receipted back into stock.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-3">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const value = manual;
                setManual("");
                handleCode(value);
                inputRef.current?.focus();
              }}
            >
              <Input
                ref={inputRef}
                value={manual}
                onChange={(e) => setManual(e.target.value)}
                placeholder="Scan each device as you unpack it"
                className="h-14 font-mono text-base"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                aria-label="Scan input"
              />
            </form>

            {!cameraActive ? (
              <Button
                variant="outline"
                className="w-full gap-2"
                onClick={() => setCameraActive(true)}
              >
                <Camera className="h-4 w-4" />
                Use phone camera instead
              </Button>
            ) : (
              <CameraScanner
                onScan={handleCode}
                active={cameraActive}
                onActiveChange={setCameraActive}
              />
            )}

            {unexpected.length > 0 && (
              <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-3">
                <p className="flex items-center gap-2 text-sm font-medium">
                  <AlertTriangle className="h-4 w-4 text-destructive" />
                  Not expected from {site?.name}
                </p>
                <ul className="mt-2 space-y-1 text-sm">
                  {unexpected.map((code) => (
                    <li key={code} className="font-mono break-all">
                      {code}
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-muted-foreground">
                  These don&apos;t match anything out at this site — check whether they belong to a
                  different shipment, or aren&apos;t in the system at all.
                </p>
                <Button
                  variant="ghost"
                  size="sm"
                  className="mt-1 h-7 text-xs"
                  onClick={() => setUnexpected([])}
                >
                  Clear list
                </Button>
              </div>
            )}

            <div className="flex flex-col gap-2">
              <Button
                className="h-11 gap-2"
                disabled={scanned.length === 0}
                onClick={() => setConfirmOpen(true)}
              >
                <PackageCheck className="h-4 w-4" />
                Receipt {scanned.length > 0 ? pluralise(scanned.length, "device") : "scanned"} into
                stock
              </Button>

              {missing.length > 0 && scanned.length > 0 && (
                <Button variant="outline" onClick={() => setMissingOpen(true)}>
                  Flag {pluralise(missing.length, "device")} as not received
                </Button>
              )}
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-semibold">
                Still to scan
                <span className="ml-2 text-sm font-normal text-muted-foreground">
                  {missing.length}
                </span>
              </h2>
              {missing.length > 8 && (
                <div className="relative w-40">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={term}
                    onChange={(e) => setTerm(e.target.value)}
                    placeholder="Find"
                    className="h-8 pl-8 text-xs"
                  />
                </div>
              )}
            </div>

            <ul className="max-h-[28rem] divide-y overflow-y-auto rounded-lg border">
              {visibleMissing.length === 0 ? (
                <li className="flex flex-col items-center gap-1 p-8 text-center">
                  <CheckCircle2 className="h-6 w-6 text-emerald-600" />
                  <p className="text-sm font-medium">Everything scanned</p>
                </li>
              ) : (
                visibleMissing.map((d) => (
                  <li key={d.device_id} className="flex items-center gap-3 px-3 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="font-mono text-sm font-medium">{d.serial_number}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {STATUS_LABEL[d.status]}
                        {d.assigned_name ? ` · ${d.assigned_name}` : ""}
                        {d.expected_return_date ? ` · due ${formatDate(d.expected_return_date)}` : ""}
                      </p>
                    </div>
                    {d.days_overdue > 0 && (
                      <span className="whitespace-nowrap rounded-md border border-destructive/40 bg-destructive/5 px-2 py-0.5 text-xs font-medium text-destructive">
                        {d.days_overdue}d overdue
                      </span>
                    )}
                  </li>
                ))
              )}
            </ul>

            {scanned.length > 0 && (
              <details className="rounded-lg border">
                <summary className="cursor-pointer px-3 py-2 text-sm font-medium">
                  Scanned ({scanned.length})
                </summary>
                <ul className="max-h-64 divide-y overflow-y-auto border-t">
                  {scanned.map((d) => (
                    <li key={d.device_id} className="flex items-center gap-2 px-3 py-2">
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                      <span className="font-mono text-sm">{d.serial_number}</span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        </div>
      )}

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Receipt into stock</DialogTitle>
            <DialogDescription>
              {pluralise(scanned.length, "device")} will return to office stock and become
              available to reallocate.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="receipt-condition">Set condition (optional)</Label>
              <Select value={condition} onValueChange={setCondition}>
                <SelectTrigger id="receipt-condition">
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
            </div>

            {missing.length > 0 && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm dark:border-amber-900 dark:bg-amber-950">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <span>
                  {pluralise(missing.length, "device")} from {site?.name} still hasn&apos;t been
                  scanned. They&apos;ll stay listed as out at site.
                </span>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmOpen(false)}>
              Cancel
            </Button>
            <Button onClick={confirmReceipt} disabled={pending}>
              {pending && <Loader2 className="h-4 w-4 animate-spin" />}
              Receipt {scanned.length}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={missingOpen} onOpenChange={setMissingOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Flag devices as not received</DialogTitle>
            <DialogDescription>
              {pluralise(missing.length, "device")} expected back from {site?.name} were not
              scanned. Each gets a dated note on its history so the gap is on the record.
            </DialogDescription>
          </DialogHeader>

          <label className="flex items-start gap-2 rounded-lg border p-3 text-sm">
            <input
              type="checkbox"
              checked={markLost}
              onChange={(e) => setMarkLost(e.target.checked)}
              className="mt-0.5 h-4 w-4"
            />
            <span>
              <span className="font-medium">Also set condition to Lost/Missing</span>
              <span className="mt-0.5 block text-muted-foreground">
                Only do this once you&apos;ve genuinely given up on them — it shows in every report.
              </span>
            </span>
          </label>

          <DialogFooter>
            <Button variant="outline" onClick={() => setMissingOpen(false)}>
              Cancel
            </Button>
            <Button onClick={confirmMissing} disabled={pending}>
              {pending && <Loader2 className="h-4 w-4 animate-spin" />}
              Flag {missing.length}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone?: "success" | "warn" | "error";
}) {
  return (
    <div
      className={cn(
        "rounded-lg border px-3 py-1.5",
        tone === "success" && "border-emerald-200 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950",
        tone === "warn" && "border-amber-200 bg-amber-50 dark:border-amber-900 dark:bg-amber-950",
        tone === "error" && "border-destructive/40 bg-destructive/5",
      )}
    >
      <span className="block text-xs text-muted-foreground">{label}</span>
      <span className="block text-lg font-semibold tabular-nums leading-tight">{value}</span>
    </div>
  );
}
