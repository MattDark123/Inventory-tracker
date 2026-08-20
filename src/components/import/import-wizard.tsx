"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FileSpreadsheet,
  Download,
  Loader2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import type { Site } from "@/lib/types";
import { pluralise } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { parseUpload, UploadParseError } from "@/lib/parse-upload";
import { importDevices, type ImportResult, type ImportRow } from "@/server/actions/import";

/** Target fields, and the header names commonly seen in exports. */
const FIELDS: { key: keyof ImportRow; label: string; required?: boolean; aliases: string[] }[] = [
  {
    key: "serial_number",
    label: "Serial Number",
    required: true,
    aliases: ["serial", "serial number", "serial_number", "serialnumber", "sn"],
  },
  {
    key: "device_type",
    label: "Device Type (Carer/Resident)",
    required: true,
    aliases: ["device type", "device_type", "type", "category", "population"],
  },
  {
    key: "asset_tag",
    label: "Asset Tag / Barcode ID",
    aliases: ["asset tag", "asset_tag", "assettag", "barcode", "barcode id", "asset id", "tag"],
  },
  { key: "role", label: "Role", aliases: ["role", "job role", "position", "designation"] },
  {
    key: "assigned_name",
    label: "Assigned Name",
    aliases: ["assigned name", "assigned_name", "assigned to", "assigned", "user", "name", "resident name"],
  },
  { key: "site", label: "Site / Location", aliases: ["site", "location", "facility", "home"] },
  { key: "condition", label: "Condition", aliases: ["condition", "state", "status of device"] },
  {
    key: "hardware_model",
    label: "Model",
    aliases: ["model", "hardware model", "device model", "hardware", "make/model"],
  },
  { key: "notes", label: "Notes", aliases: ["notes", "note", "comments", "comment", "remarks"] },
];

type Stage = "upload" | "map" | "done";

export function ImportWizard({ sites }: { sites: Site[] }) {
  const router = useRouter();

  const [stage, setStage] = useState<Stage>("upload");
  const [fileName, setFileName] = useState("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<Record<string, string>[]>([]);
  const [mapping, setMapping] = useState<Partial<Record<keyof ImportRow, string>>>({});
  const [updateExisting, setUpdateExisting] = useState(true);
  const [pending, setPending] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);

  async function handleFile(file: File) {
    setFileName(file.name);
    setParsing(true);

    try {
      // Sniffs the actual bytes, so a spreadsheet is read as a spreadsheet
      // rather than silently parsed as text.
      const { headers: fields, rows: parsedRows } = await parseUpload(file);

      setHeaders(fields);
      setRows(parsedRows);

      // Guess the mapping from the header names so most files need no work.
      const guessed: Partial<Record<keyof ImportRow, string>> = {};
      for (const field of FIELDS) {
        const match = fields.find((h) => {
          const normalised = h.trim().toLowerCase();
          return normalised === field.key || field.aliases.includes(normalised);
        });
        if (match) guessed[field.key] = match;
      }
      setMapping(guessed);
      setStage("map");
    } catch (e) {
      setFileName("");
      toast.error(
        e instanceof UploadParseError
          ? e.message
          : "That file could not be read. Try the template below.",
      );
    } finally {
      setParsing(false);
    }
  }

  const preview = useMemo(() => {
    if (!mapping.serial_number) return [];
    return rows.slice(0, 5).map((row) => {
      const out: Record<string, string> = {};
      for (const field of FIELDS) {
        const source = mapping[field.key];
        out[field.key] = source ? (row[source] ?? "") : "";
      }
      return out;
    });
  }, [rows, mapping]);

  const canImport = Boolean(mapping.serial_number && mapping.device_type);

  async function runImport() {
    setPending(true);

    const payload: ImportRow[] = rows.map((row) => ({
      serial_number: mapping.serial_number ? (row[mapping.serial_number] ?? "") : "",
      device_type: mapping.device_type ? (row[mapping.device_type] ?? "") : "",
      asset_tag: mapping.asset_tag ? row[mapping.asset_tag] : null,
      role: mapping.role ? row[mapping.role] : null,
      assigned_name: mapping.assigned_name ? row[mapping.assigned_name] : null,
      site: mapping.site ? row[mapping.site] : null,
      condition: mapping.condition ? row[mapping.condition] : null,
      hardware_model: mapping.hardware_model ? row[mapping.hardware_model] : null,
      notes: mapping.notes ? row[mapping.notes] : null,
    }));

    const res = await importDevices(payload, { updateExisting });
    setPending(false);
    setResult(res);
    setStage("done");

    if (res.error) toast.error(res.error);
    else toast.success(`Imported ${pluralise(res.inserted, "new device")}`);

    router.refresh();
  }

  if (stage === "done" && result) {
    return <ImportSummary result={result} onReset={() => reset()} />;
  }

  function reset() {
    setStage("upload");
    setRows([]);
    setHeaders([]);
    setMapping({});
    setResult(null);
    setFileName("");
  }

  return (
    <div className="space-y-4">
      {stage === "upload" && (
        <Card>
          <CardContent className="p-6">
            <label className="flex cursor-pointer flex-col items-center gap-3 rounded-lg border-2 border-dashed p-10 text-center transition-colors hover:bg-accent">
              <Upload className="h-8 w-8 text-muted-foreground" />
              <div>
                <p className="font-medium">
                  {parsing ? "Reading file…" : "Choose a CSV or Excel file"}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  .csv or .xlsx, one device per row, with a header row naming the columns.
                </p>
              </div>
              <input
                type="file"
                accept=".csv,.tsv,.txt,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleFile(file);
                }}
              />
              <span className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">
                {parsing ? "Reading…" : "Select file"}
              </span>
            </label>

            <div className="mt-5 flex flex-wrap items-center gap-3 rounded-lg border bg-muted/40 p-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">Not sure of the format?</p>
                <p className="text-sm text-muted-foreground">
                  Download the template, paste your devices under the headings, and it will import
                  with no column mapping needed.
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                <Button variant="outline" asChild>
                  <a href="/api/devices/template" download>
                    <Download className="h-4 w-4" />
                    Blank template
                  </a>
                </Button>
                <Button variant="ghost" asChild>
                  <a href="/api/devices/template?examples=1" download>
                    With examples
                  </a>
                </Button>
              </div>
            </div>

            <div className="mt-5 space-y-2 text-sm">
              <p className="font-medium">What the importer expects</p>
              <ul className="list-inside list-disc space-y-1 text-muted-foreground">
                <li>
                  <span className="font-medium text-foreground">Serial Number</span> and{" "}
                  <span className="font-medium text-foreground">Device Type</span> are required;
                  everything else is optional.
                </li>
                <li>Device Type must read as Carer or Resident (Staff and Client also work).</li>
                <li>
                  Carer serials must be numeric; resident serials alphanumeric. Rows breaking that
                  are reported rather than silently altered.
                </li>
                <li>
                  Site names must already exist under Sites. Devices without a site land in office
                  stock.
                </li>
                <li>
                  Devices are matched on serial number, so re-running the same file updates rather
                  than duplicates.
                </li>
              </ul>
            </div>
          </CardContent>
        </Card>
      )}

      {stage === "map" && (
        <>
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <FileSpreadsheet className="h-4 w-4" />
                {fileName}
                <span className="font-normal text-muted-foreground">
                  · {rows.length.toLocaleString("en-AU")} rows
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {FIELDS.map((field) => (
                  <div key={field.key} className="space-y-1.5">
                    <Label htmlFor={`map-${field.key}`}>
                      {field.label}
                      {field.required && <span className="ml-1 text-destructive">*</span>}
                    </Label>
                    <Select
                      value={mapping[field.key] ?? "__none__"}
                      onValueChange={(v) =>
                        setMapping((prev) => ({
                          ...prev,
                          [field.key]: v === "__none__" ? undefined : v,
                        }))
                      }
                    >
                      <SelectTrigger id={`map-${field.key}`}>
                        <SelectValue placeholder="Not mapped" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">Not mapped</SelectItem>
                        {headers.map((h) => (
                          <SelectItem key={h} value={h}>
                            {h}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ))}
              </div>

              <label className="flex items-start gap-2 rounded-lg border p-3 text-sm">
                <input
                  type="checkbox"
                  checked={updateExisting}
                  onChange={(e) => setUpdateExisting(e.target.checked)}
                  className="mt-0.5 h-4 w-4"
                />
                <span>
                  <span className="font-medium">Update devices that already exist</span>
                  <span className="mt-0.5 block text-muted-foreground">
                    Matches on serial number and refreshes the descriptive fields. Status, site and
                    dates are never overwritten — those belong to the workflow. Untick to skip them
                    entirely.
                  </span>
                </span>
              </label>
            </CardContent>
          </Card>

          {preview.length > 0 && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Preview</CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-y bg-muted/50 text-xs text-muted-foreground">
                        {FIELDS.filter((f) => mapping[f.key]).map((f) => (
                          <th key={f.key} className="whitespace-nowrap px-3 py-2 text-left font-semibold">
                            {f.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {preview.map((row, i) => (
                        <tr key={i} className="border-b last:border-0">
                          {FIELDS.filter((f) => mapping[f.key]).map((f) => (
                            <td key={f.key} className="whitespace-nowrap px-3 py-2">
                              {row[f.key] || <span className="text-muted-foreground">—</span>}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button variant="outline" onClick={reset}>
              Choose a different file
            </Button>
            <Button onClick={runImport} disabled={!canImport || pending}>
              {pending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ArrowRight className="h-4 w-4" />
              )}
              Import {rows.length.toLocaleString("en-AU")} rows
            </Button>
          </div>

          {!canImport && (
            <p className="text-sm text-destructive">
              Map both Serial Number and Device Type before importing.
            </p>
          )}
        </>
      )}

      {sites.length <= 1 && stage === "map" && mapping.site && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm dark:border-amber-900 dark:bg-amber-950">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <span>
            You&apos;ve mapped a Site column but only the office site exists. Create your sites
            first, or unmap that column so everything imports into stock.
          </span>
        </div>
      )}
    </div>
  );
}

function ImportSummary({ result, onReset }: { result: ImportResult; onReset: () => void }) {
  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="p-6">
          <div className="flex items-center gap-3">
            {result.ok ? (
              <CheckCircle2 className="h-8 w-8 text-emerald-600" />
            ) : (
              <AlertTriangle className="h-8 w-8 text-destructive" />
            )}
            <div>
              <p className="text-lg font-semibold">
                {result.ok ? "Import finished" : "Import did not complete"}
              </p>
              {result.error && <p className="text-sm text-muted-foreground">{result.error}</p>}
            </div>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-4">
            <Stat label="Created" value={result.inserted} />
            <Stat label="Updated" value={result.updated} />
            <Stat label="Skipped" value={result.skipped} />
            <Stat label="Issues" value={result.issues.length} tone={result.issues.length ? "warn" : undefined} />
          </div>
        </CardContent>
      </Card>

      {result.issues.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">
              Rows that were not imported ({result.issues.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <div className="max-h-80 overflow-y-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-muted/95">
                  <tr className="border-y text-xs text-muted-foreground">
                    <th className="px-3 py-2 text-left font-semibold">Row</th>
                    <th className="px-3 py-2 text-left font-semibold">Serial</th>
                    <th className="px-3 py-2 text-left font-semibold">Problem</th>
                  </tr>
                </thead>
                <tbody>
                  {result.issues.map((issue, i) => (
                    <tr key={i} className="border-b last:border-0">
                      <td className="px-3 py-1.5 tabular-nums text-muted-foreground">
                        {issue.row || "—"}
                      </td>
                      <td className="px-3 py-1.5 font-mono text-xs">{issue.serial || "—"}</td>
                      <td className="px-3 py-1.5">{issue.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      <div className="flex gap-2">
        <Button onClick={onReset}>Import another file</Button>
        <Button variant="outline" asChild>
          <Link href="/devices">View devices</Link>
        </Button>
      </div>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: "warn" }) {
  return (
    <div
      className={
        tone === "warn"
          ? "rounded-lg border border-amber-200 bg-amber-50 p-3 dark:border-amber-900 dark:bg-amber-950"
          : "rounded-lg border p-3"
      }
    >
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-xl font-semibold tabular-nums">{value.toLocaleString("en-AU")}</p>
    </div>
  );
}
