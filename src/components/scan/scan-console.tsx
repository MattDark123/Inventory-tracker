"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  Inbox,
  Keyboard,
  Loader2,
  ScanBarcode,
} from "lucide-react";
import { toast } from "sonner";
import type { ScanResolution } from "@/lib/types";
import { STATUS_LABEL, TYPE_LABEL } from "@/lib/constants";
import { pluralise } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { resolveScans } from "@/server/actions/devices";
import { useSelection } from "@/components/selection/selection-provider";
import { SelectionQueueList } from "@/components/selection/selection-queue-dialog";
import { BulkActionsMenu } from "@/components/selection/bulk-actions";
import { CameraScanner } from "@/components/scan/camera-scanner";
import {
  useScanCapture,
  useScanDeduper,
  useScanFeedback,
} from "@/components/scan/use-scan-capture";

type ScanOutcome =
  | { kind: "added"; code: string; device: ScanResolution }
  | { kind: "duplicate"; code: string; device: ScanResolution }
  | { kind: "unknown"; code: string }
  | { kind: "error"; code: string; message: string };

export function ScanConsole() {
  const selection = useSelection();
  const dedupe = useScanDeduper();
  const feedback = useScanFeedback();

  const [cameraActive, setCameraActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [outcomes, setOutcomes] = useState<ScanOutcome[]>([]);
  const [manualValue, setManualValue] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);

  const record = useCallback((outcome: ScanOutcome) => {
    // Keep a short visible history; the queue itself is the source of truth.
    setOutcomes((prev) => [outcome, ...prev].slice(0, 25));
  }, []);

  const handleCode = useCallback(
    async (rawCode: string) => {
      const code = rawCode.trim();
      if (!code) return;
      if (!dedupe(code)) return;

      setBusy(true);
      const result = await resolveScans([code]);
      setBusy(false);

      if (!result.ok) {
        feedback("error");
        record({ kind: "error", code, message: result.error ?? "Lookup failed." });
        return;
      }

      const match = result.results[0];

      if (!match || !match.device_id) {
        feedback("error");
        record({ kind: "unknown", code });
        return;
      }

      if (selection.has(match.device_id)) {
        feedback("error");
        record({ kind: "duplicate", code, device: match });
        return;
      }

      selection.add({
        id: match.device_id,
        serial_number: match.serial_number!,
        asset_tag: match.asset_tag,
        device_type: match.device_type!,
        status: match.status!,
        condition: match.condition!,
        assigned_name: match.assigned_name,
        site_name: match.site_name,
      });
      feedback("success");
      record({ kind: "added", code, device: match });
    },
    [dedupe, feedback, record, selection],
  );

  // Catches scans from a HID scanner when focus has drifted off the input.
  useScanCapture({ onScan: handleCode, enabled: !busy });

  // Keep the scan box focused so a dedicated scanner always lands somewhere.
  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.focus();

    function refocus() {
      // Don't fight a dialog or another deliberate focus target.
      const active = document.activeElement;
      if (active && active !== document.body && active !== input) return;
      input?.focus();
    }

    const interval = setInterval(refocus, 1500);
    return () => clearInterval(interval);
  }, []);

  async function submitManual(e: React.FormEvent) {
    e.preventDefault();
    const value = manualValue;
    setManualValue("");
    await handleCode(value);
    inputRef.current?.focus();
  }

  async function submitBatch(text: string) {
    const codes = text
      .split(/[\s,;]+/)
      .map((c) => c.trim())
      .filter(Boolean);
    if (codes.length === 0) return;

    setBusy(true);
    const result = await resolveScans(codes);
    setBusy(false);

    if (!result.ok) {
      toast.error(result.error ?? "Could not look those up.");
      return;
    }

    const matched = result.results.filter((r) => r.device_id);
    const unknown = result.results.filter((r) => !r.device_id);

    const { added, duplicates } = selection.addMany(
      matched.map((m) => ({
        id: m.device_id!,
        serial_number: m.serial_number!,
        asset_tag: m.asset_tag,
        device_type: m.device_type!,
        status: m.status!,
        condition: m.condition!,
        assigned_name: m.assigned_name,
        site_name: m.site_name,
      })),
    );

    for (const u of unknown) record({ kind: "unknown", code: u.code });

    if (added > 0) toast.success(`Added ${pluralise(added, "device")} to the queue`);
    if (duplicates > 0) toast.info(`${duplicates} already in the queue`);
    if (unknown.length > 0) {
      toast.error(`${pluralise(unknown.length, "code")} not recognised`);
      feedback("error");
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="space-y-4">
        <Tabs defaultValue="scanner">
          <TabsList className="grid w-full grid-cols-3">
            <TabsTrigger value="scanner">
              <Keyboard className="h-4 w-4" />
              <span className="hidden sm:inline">Scanner</span>
            </TabsTrigger>
            <TabsTrigger value="camera">
              <ScanBarcode className="h-4 w-4" />
              <span className="hidden sm:inline">Camera</span>
            </TabsTrigger>
            <TabsTrigger value="paste">
              <Inbox className="h-4 w-4" />
              <span className="hidden sm:inline">Paste list</span>
            </TabsTrigger>
          </TabsList>

          <TabsContent value="scanner" className="space-y-3">
            <form onSubmit={submitManual} className="space-y-2">
              <div className="relative">
                <Input
                  ref={inputRef}
                  value={manualValue}
                  onChange={(e) => setManualValue(e.target.value)}
                  placeholder="Scan or type a serial / asset tag"
                  className="h-14 pr-10 font-mono text-base"
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  enterKeyHint="done"
                  aria-label="Scan input"
                />
                {busy && (
                  <Loader2 className="absolute right-3 top-1/2 h-5 w-5 -translate-y-1/2 animate-spin text-muted-foreground" />
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                A USB or Bluetooth scanner works here with no setup — it types the code and presses
                Enter. This box stays focused so scans always land, even if you tap elsewhere.
              </p>
            </form>
          </TabsContent>

          <TabsContent value="camera">
            <CameraScanner
              onScan={handleCode}
              active={cameraActive}
              onActiveChange={setCameraActive}
            />
          </TabsContent>

          <TabsContent value="paste">
            <PasteList onSubmit={submitBatch} busy={busy} />
          </TabsContent>
        </Tabs>

        <ScanHistory outcomes={outcomes} onClear={() => setOutcomes([])} />
      </div>

      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-semibold">Selection queue</h2>
            <p className="text-sm text-muted-foreground">
              {selection.count === 0
                ? "Nothing queued yet"
                : `${pluralise(selection.count, "device")} ready`}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {selection.count > 0 && (
              <Button variant="ghost" size="sm" onClick={selection.clear}>
                Clear
              </Button>
            )}
            <BulkActionsMenu />
          </div>
        </div>

        <SelectionQueueList />
      </div>
    </div>
  );
}

function PasteList({
  onSubmit,
  busy,
}: {
  onSubmit: (text: string) => void | Promise<void>;
  busy: boolean;
}) {
  const [text, setText] = useState("");

  return (
    <form
      className="space-y-2"
      onSubmit={async (e) => {
        e.preventDefault();
        await onSubmit(text);
        setText("");
      }}
    >
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={8}
        placeholder={"5000123\n5000124\nRES-00042A"}
        className="w-full rounded-md border border-input bg-background p-3 font-mono text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      <p className="text-xs text-muted-foreground">
        One code per line, or separated by spaces or commas. Useful for a packing list emailed from
        site.
      </p>
      <Button type="submit" disabled={busy || !text.trim()} className="w-full">
        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
        Add to queue
      </Button>
    </form>
  );
}

function ScanHistory({
  outcomes,
  onClear,
}: {
  outcomes: ScanOutcome[];
  onClear: () => void;
}) {
  if (outcomes.length === 0) return null;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-medium">Recent scans</h3>
        <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={onClear}>
          Clear
        </Button>
      </div>

      <ul className="space-y-1.5">
        {outcomes.map((outcome, index) => (
          <li
            key={`${outcome.code}-${index}`}
            className={
              outcome.kind === "added"
                ? "flex items-start gap-2 rounded-md border border-emerald-200 bg-emerald-50 p-2 text-sm dark:border-emerald-900 dark:bg-emerald-950"
                : outcome.kind === "duplicate"
                  ? "flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-2 text-sm dark:border-amber-900 dark:bg-amber-950"
                  : "flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/5 p-2 text-sm"
            }
          >
            {outcome.kind === "added" ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            ) : (
              <AlertCircle
                className={
                  outcome.kind === "duplicate"
                    ? "mt-0.5 h-4 w-4 shrink-0 text-amber-600"
                    : "mt-0.5 h-4 w-4 shrink-0 text-destructive"
                }
              />
            )}

            <div className="min-w-0 flex-1">
              {outcome.kind === "added" && (
                <>
                  <p className="font-mono font-medium">{outcome.device.serial_number}</p>
                  <p className="text-xs text-muted-foreground">
                    {TYPE_LABEL[outcome.device.device_type!]} ·{" "}
                    {STATUS_LABEL[outcome.device.status!]}
                    {outcome.device.site_name ? ` · ${outcome.device.site_name}` : ""}
                    {outcome.device.matched_on === "asset_tag" ? " · matched asset tag" : ""}
                  </p>
                </>
              )}

              {outcome.kind === "duplicate" && (
                <>
                  <p className="font-mono font-medium">{outcome.device.serial_number}</p>
                  <p className="text-xs text-muted-foreground">Already in the queue</p>
                </>
              )}

              {outcome.kind === "unknown" && (
                <>
                  <p className="font-mono font-medium break-all">{outcome.code}</p>
                  <p className="text-xs">
                    Not recognised — no device has this serial number or asset tag.{" "}
                    <Link
                      href={`/devices?q=${encodeURIComponent(outcome.code)}`}
                      className="underline underline-offset-2"
                    >
                      Search for it
                    </Link>
                  </p>
                </>
              )}

              {outcome.kind === "error" && (
                <>
                  <p className="font-mono font-medium break-all">{outcome.code}</p>
                  <p className="text-xs">{outcome.message}</p>
                </>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
