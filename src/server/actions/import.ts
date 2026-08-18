"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient, requireAdmin } from "@/lib/supabase/server";

export type ImportRow = {
  serial_number: string;
  asset_tag?: string | null;
  device_type: string;
  role?: string | null;
  assigned_name?: string | null;
  site?: string | null;
  condition?: string | null;
  hardware_model?: string | null;
  notes?: string | null;
};

export type ImportIssue = { row: number; serial: string; message: string };

export type ImportResult = {
  ok: boolean;
  inserted: number;
  updated: number;
  skipped: number;
  issues: ImportIssue[];
  error?: string;
};

const CONDITIONS = new Set(["good", "damaged", "faulty", "lost"]);

/** Values seen in exports from other systems, mapped onto our enum. */
const CONDITION_ALIASES: Record<string, string> = {
  ok: "good",
  working: "good",
  serviceable: "good",
  broken: "faulty",
  "not working": "faulty",
  missing: "lost",
  "lost/missing": "lost",
  "lost / missing": "lost",
  "write-off": "lost",
};

const TYPE_ALIASES: Record<string, string> = {
  carer: "carer",
  carers: "carer",
  staff: "carer",
  resident: "resident",
  residents: "resident",
  client: "resident",
};

const rowSchema = z.object({
  serial_number: z.string().trim().min(1).max(64),
  asset_tag: z.string().trim().max(64).nullish(),
  device_type: z.enum(["resident", "carer"]),
  role: z.string().trim().max(64).nullish(),
  assigned_name: z.string().trim().max(200).nullish(),
  site: z.string().trim().max(120).nullish(),
  condition: z.enum(["good", "damaged", "faulty", "lost"]).nullish(),
  hardware_model: z.string().trim().max(120).nullish(),
  notes: z.string().trim().max(5000).nullish(),
});

const BATCH = 500;

/**
 * Bulk import. Devices are matched on serial number: existing ones are updated
 * in place so a re-run of the same file is safe, rather than erroring out
 * halfway or creating duplicates.
 *
 * Imports land devices in office stock. Their allocation state comes from the
 * workflow, not the spreadsheet, so the audit trail starts clean.
 */
export async function importDevices(
  rows: ImportRow[],
  options: { updateExisting: boolean },
): Promise<ImportResult> {
  const issues: ImportIssue[] = [];

  try {
    const profile = await requireAdmin();

    if (rows.length === 0) return { ok: false, inserted: 0, updated: 0, skipped: 0, issues, error: "The file had no rows." };
    if (rows.length > 20000) {
      return {
        ok: false,
        inserted: 0,
        updated: 0,
        skipped: 0,
        issues,
        error: "That's over 20,000 rows. Split the file and import it in parts.",
      };
    }

    const supabase = await createClient();

    // Resolve site names to ids up front; unknown names become an issue rather
    // than silently dropping the device's location.
    const { data: siteRows } = await supabase.from("sites").select("id, name, is_office");
    const sitesByName = new Map(
      (siteRows ?? []).map((s) => [s.name.toLowerCase(), s as { id: string; name: string; is_office: boolean }]),
    );
    const officeId = (siteRows ?? []).find((s) => s.is_office)?.id ?? null;

    const prepared: Record<string, unknown>[] = [];
    const seenSerials = new Set<string>();
    const noteBySerial = new Map<string, string>();

    rows.forEach((raw, index) => {
      const lineNumber = index + 2; // +1 for zero-index, +1 for the header row.
      const serial = (raw.serial_number ?? "").trim();

      if (!serial) {
        issues.push({ row: lineNumber, serial: "", message: "Missing serial number" });
        return;
      }
      if (seenSerials.has(serial.toLowerCase())) {
        issues.push({ row: lineNumber, serial, message: "Duplicate serial number within this file" });
        return;
      }

      const typeRaw = (raw.device_type ?? "").trim().toLowerCase();
      const deviceType = TYPE_ALIASES[typeRaw];
      if (!deviceType) {
        issues.push({
          row: lineNumber,
          serial,
          message: `Device type "${raw.device_type ?? ""}" is not Carer or Resident`,
        });
        return;
      }

      if (deviceType === "carer" && !/^\d+$/.test(serial)) {
        issues.push({
          row: lineNumber,
          serial,
          message: "Carer serial numbers must be numeric only",
        });
        return;
      }
      if (deviceType === "resident" && !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(serial)) {
        issues.push({
          row: lineNumber,
          serial,
          message: "Resident serial numbers must be alphanumeric",
        });
        return;
      }

      const conditionRaw = (raw.condition ?? "").trim().toLowerCase();
      const condition = conditionRaw
        ? (CONDITIONS.has(conditionRaw) ? conditionRaw : CONDITION_ALIASES[conditionRaw])
        : "good";
      if (conditionRaw && !condition) {
        issues.push({ row: lineNumber, serial, message: `Unrecognised condition "${raw.condition}"` });
        return;
      }

      let siteId = officeId;
      const siteName = (raw.site ?? "").trim();
      if (siteName) {
        const match = sitesByName.get(siteName.toLowerCase());
        if (!match) {
          issues.push({
            row: lineNumber,
            serial,
            message: `Unknown site "${siteName}" — create it on the Sites screen first`,
          });
          return;
        }
        siteId = match.id;
      }

      const parsed = rowSchema.safeParse({
        serial_number: serial,
        asset_tag: raw.asset_tag?.trim() || null,
        device_type: deviceType,
        role: deviceType === "carer" ? raw.role?.trim() || null : null,
        assigned_name: raw.assigned_name?.trim() || null,
        site: siteName || null,
        condition,
        hardware_model: raw.hardware_model?.trim() || null,
        notes: raw.notes?.trim() || null,
      });

      if (!parsed.success) {
        issues.push({ row: lineNumber, serial, message: parsed.error.issues[0].message });
        return;
      }

      seenSerials.add(serial.toLowerCase());
      if (parsed.data.notes) noteBySerial.set(serial.toLowerCase(), parsed.data.notes);

      prepared.push({
        serial_number: parsed.data.serial_number,
        asset_tag: parsed.data.asset_tag,
        device_type: parsed.data.device_type,
        role: parsed.data.role,
        assigned_name: parsed.data.assigned_name,
        condition: parsed.data.condition,
        hardware_model: parsed.data.hardware_model,
        site_id: siteId,
        // Imported devices start in stock; workflow actions move them from here.
        status: "in_office",
      });
    });

    if (prepared.length === 0) {
      return {
        ok: false,
        inserted: 0,
        updated: 0,
        skipped: rows.length,
        issues,
        error: "No valid rows to import.",
      };
    }

    // Which serials already exist decides insert vs update counts, and lets us
    // honour "skip existing" without a second round trip per row.
    const existing = new Set<string>();
    for (let i = 0; i < prepared.length; i += BATCH) {
      const chunk = prepared.slice(i, i + BATCH);
      const { data } = await supabase
        .from("devices")
        .select("serial_number")
        .in(
          "serial_number",
          chunk.map((r) => r.serial_number as string),
        );
      for (const row of data ?? []) existing.add(row.serial_number.toLowerCase());
    }

    const toInsert = prepared.filter((r) => !existing.has((r.serial_number as string).toLowerCase()));
    const toUpdate = options.updateExisting
      ? prepared.filter((r) => existing.has((r.serial_number as string).toLowerCase()))
      : [];
    const skipped = prepared.length - toInsert.length - toUpdate.length;

    let inserted = 0;
    for (let i = 0; i < toInsert.length; i += BATCH) {
      const chunk = toInsert.slice(i, i + BATCH);
      const { error, count } = await supabase
        .from("devices")
        .insert(chunk, { count: "exact" });

      if (error) {
        issues.push({
          row: 0,
          serial: "",
          message: `Rows ${i + 1}–${i + chunk.length}: ${error.message}`,
        });
        continue;
      }
      inserted += count ?? chunk.length;
    }

    let updated = 0;
    for (const row of toUpdate) {
      // Updates only touch descriptive fields — never status, site or dates,
      // which belong to the workflow.
      const { error } = await supabase
        .from("devices")
        .update({
          asset_tag: row.asset_tag,
          device_type: row.device_type,
          role: row.role,
          assigned_name: row.assigned_name,
          condition: row.condition,
          hardware_model: row.hardware_model,
        })
        .eq("serial_number", row.serial_number as string);

      if (error) {
        issues.push({
          row: 0,
          serial: row.serial_number as string,
          message: error.message,
        });
        continue;
      }
      updated++;
    }

    // Attach any note column against the devices that now exist.
    if (noteBySerial.size > 0) {
      const serials = [...noteBySerial.keys()];
      for (let i = 0; i < serials.length; i += BATCH) {
        const chunk = serials.slice(i, i + BATCH);
        const { data } = await supabase
          .from("devices")
          .select("id, serial_number")
          .in("serial_number", chunk);

        const noteRows = (data ?? [])
          .map((d) => ({
            device_id: d.id as string,
            body: noteBySerial.get((d.serial_number as string).toLowerCase()) ?? "",
            created_by: profile.id,
          }))
          .filter((n) => n.body);

        if (noteRows.length > 0) await supabase.from("device_notes").insert(noteRows);
      }
    }

    revalidatePath("/devices");
    revalidatePath("/dashboard");

    return { ok: true, inserted, updated, skipped, issues };
  } catch (e) {
    return {
      ok: false,
      inserted: 0,
      updated: 0,
      skipped: 0,
      issues,
      error: e instanceof Error ? e.message : "The import failed.",
    };
  }
}
