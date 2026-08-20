"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient, requireAdmin, requireProfile } from "@/lib/supabase/server";
import { applyFilters, parseFilters, type RawSearchParams } from "@/lib/device-filters";
import type { OutstandingDevice, ScanResolution, WorkflowResult } from "@/lib/types";

/** Uniform result so every caller can report partial success honestly. */
export type ActionResult = {
  ok: boolean;
  succeeded: WorkflowResult[];
  failed: WorkflowResult[];
  error?: string;
};

const uuidList = z.array(z.string().uuid()).min(1, "Select at least one device.").max(5000);

function summarise(rows: WorkflowResult[] | null): ActionResult {
  const all = rows ?? [];
  const succeeded = all.filter((r) => r.ok);
  const failed = all.filter((r) => !r.ok);
  return { ok: failed.length === 0 && succeeded.length > 0, succeeded, failed };
}

function fail(message: string): ActionResult {
  return { ok: false, succeeded: [], failed: [], error: message };
}

function refresh() {
  revalidatePath("/devices");
  revalidatePath("/dashboard");
  revalidatePath("/scan");
}

/** Postgres exceptions raised by the workflow functions are user-facing text. */
function readableError(error: { message: string; code?: string }) {
  return error.message.replace(/^.*?:\s*/, "").trim() || "Something went wrong.";
}

// ---------------------------------------------------------------------------
// Workflow transitions
// ---------------------------------------------------------------------------

export async function allocateDevices(input: {
  deviceIds: string[];
  siteId: string;
  assignedName?: string;
}): Promise<ActionResult> {
  try {
    await requireProfile();
    const ids = uuidList.parse(input.deviceIds);
    const siteId = z.string().uuid("Choose a site.").parse(input.siteId);

    const supabase = await createClient();
    const { data, error } = await supabase.rpc("allocate_devices", {
      p_device_ids: ids,
      p_site_id: siteId,
      p_assigned_name: input.assignedName?.trim() || null,
    });

    if (error) return fail(readableError(error));
    refresh();
    return summarise(data as WorkflowResult[]);
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Could not allocate those devices.");
  }
}

export async function shipDevices(input: {
  deviceIds: string[];
  loanDays?: number | null;
}): Promise<ActionResult> {
  try {
    await requireProfile();
    const ids = uuidList.parse(input.deviceIds);
    const loanDays =
      input.loanDays == null
        ? null
        : z.number().int().min(1).max(3650).parse(input.loanDays);

    const supabase = await createClient();
    const { data, error } = await supabase.rpc("ship_devices", {
      p_device_ids: ids,
      p_loan_days: loanDays,
    });

    if (error) return fail(readableError(error));
    refresh();
    return summarise(data as WorkflowResult[]);
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Could not ship those devices.");
  }
}

export async function returnDevices(input: { deviceIds: string[] }): Promise<ActionResult> {
  try {
    await requireProfile();
    const ids = uuidList.parse(input.deviceIds);

    const supabase = await createClient();
    const { data, error } = await supabase.rpc("return_devices", { p_device_ids: ids });

    if (error) return fail(readableError(error));
    refresh();
    return summarise(data as WorkflowResult[]);
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Could not mark those devices returned.");
  }
}

export async function receiptDevices(input: {
  deviceIds: string[];
  condition?: string | null;
}): Promise<ActionResult> {
  try {
    await requireProfile();
    const ids = uuidList.parse(input.deviceIds);
    const condition = input.condition
      ? z.enum(["good", "damaged", "faulty", "lost"]).parse(input.condition)
      : null;

    const supabase = await createClient();
    const { data, error } = await supabase.rpc("receipt_devices", {
      p_device_ids: ids,
      p_condition: condition,
    });

    if (error) return fail(readableError(error));
    refresh();
    return summarise(data as WorkflowResult[]);
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Could not receipt those devices.");
  }
}

export async function unallocateDevices(input: { deviceIds: string[] }): Promise<ActionResult> {
  try {
    await requireProfile();
    const ids = uuidList.parse(input.deviceIds);

    const supabase = await createClient();
    const { data, error } = await supabase.rpc("unallocate_devices", { p_device_ids: ids });

    if (error) return fail(readableError(error));
    refresh();
    return summarise(data as WorkflowResult[]);
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Could not cancel those allocations.");
  }
}

export async function setAssignedName(input: {
  deviceIds: string[];
  name: string;
}): Promise<ActionResult> {
  try {
    await requireProfile();
    const ids = uuidList.parse(input.deviceIds);

    const supabase = await createClient();
    const { data, error } = await supabase.rpc("set_assigned_name", {
      p_device_ids: ids,
      p_name: input.name.trim(),
    });

    if (error) return fail(readableError(error));
    refresh();
    return summarise(data as WorkflowResult[]);
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Could not update the assigned name.");
  }
}

// ---------------------------------------------------------------------------
// Scanning
// ---------------------------------------------------------------------------

/**
 * Resolves scanned codes against serial number OR asset tag.
 * Unmatched codes come back with a null device_id so the UI can surface them
 * as a clear error instead of silently dropping the scan.
 */
export async function resolveScans(codes: string[]): Promise<{
  ok: boolean;
  results: ScanResolution[];
  error?: string;
}> {
  try {
    await requireProfile();
    const cleaned = z
      .array(z.string().trim().min(1).max(128))
      .min(1)
      .max(1000)
      .parse(codes.map((c) => c.trim()).filter(Boolean));

    const supabase = await createClient();
    const { data, error } = await supabase.rpc("resolve_scans", { p_codes: cleaned });

    if (error) return { ok: false, results: [], error: readableError(error) };
    return { ok: true, results: (data ?? []) as ScanResolution[] };
  } catch (e) {
    return {
      ok: false,
      results: [],
      error: e instanceof Error ? e.message : "Could not look up that code.",
    };
  }
}

/** Everything still out at a site — the reconciliation list for receipting. */
export async function getOutstandingAtSite(siteId: string): Promise<{
  ok: boolean;
  devices: OutstandingDevice[];
  error?: string;
}> {
  try {
    await requireProfile();
    const id = z.string().uuid("Choose a site.").parse(siteId);

    const supabase = await createClient();
    const { data, error } = await supabase.rpc("outstanding_at_site", { p_site_id: id });

    if (error) return { ok: false, devices: [], error: readableError(error) };
    return { ok: true, devices: (data ?? []) as OutstandingDevice[] };
  } catch (e) {
    return {
      ok: false,
      devices: [],
      error: e instanceof Error ? e.message : "Could not load that site's devices.",
    };
  }
}

/**
 * Devices that were expected back but never scanned. They keep their current
 * status (still out at site) and gain a dated note, so nothing disappears
 * quietly between one receipting session and the next.
 */
export async function flagMissingDevices(input: {
  deviceIds: string[];
  siteName: string;
  markLost: boolean;
}): Promise<{ ok: boolean; count: number; error?: string }> {
  try {
    const profile = await requireProfile();
    const ids = uuidList.parse(input.deviceIds);
    const stamp = new Date().toLocaleDateString("en-AU");
    const body = `Not scanned during receipting of ${input.siteName} on ${stamp}. Expected back but not physically received.`;

    const supabase = await createClient();
    const { error: noteError } = await supabase
      .from("device_notes")
      .insert(ids.map((device_id) => ({ device_id, body, created_by: profile.id })));

    if (noteError) return { ok: false, count: 0, error: readableError(noteError) };

    if (input.markLost) {
      const { error } = await supabase
        .from("devices")
        .update({ condition: "lost" })
        .in("id", ids);
      if (error) return { ok: false, count: 0, error: readableError(error) };
    }

    refresh();
    return { ok: true, count: ids.length };
  } catch (e) {
    return {
      ok: false,
      count: 0,
      error: e instanceof Error ? e.message : "Could not flag those devices.",
    };
  }
}

// ---------------------------------------------------------------------------
// Notes
// ---------------------------------------------------------------------------

export async function addDeviceNote(input: {
  deviceId: string;
  body: string;
}): Promise<{ ok: boolean; error?: string }> {
  try {
    const profile = await requireProfile();
    const deviceId = z.string().uuid().parse(input.deviceId);
    const body = z
      .string()
      .trim()
      .min(1, "A note cannot be empty.")
      .max(5000, "Notes are limited to 5000 characters.")
      .parse(input.body);

    const supabase = await createClient();
    const { error } = await supabase
      .from("device_notes")
      .insert({ device_id: deviceId, body, created_by: profile.id });

    if (error) return { ok: false, error: readableError(error) };

    revalidatePath(`/devices/${deviceId}`);
    revalidatePath("/devices");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Could not add that note." };
  }
}

/** Bulk note, used when a whole shipment needs the same annotation. */
export async function addNoteToDevices(input: {
  deviceIds: string[];
  body: string;
}): Promise<{ ok: boolean; count: number; error?: string }> {
  try {
    const profile = await requireProfile();
    const ids = uuidList.parse(input.deviceIds);
    const body = z.string().trim().min(1).max(5000).parse(input.body);

    const supabase = await createClient();
    const { error } = await supabase
      .from("device_notes")
      .insert(ids.map((device_id) => ({ device_id, body, created_by: profile.id })));

    if (error) return { ok: false, count: 0, error: readableError(error) };

    refresh();
    return { ok: true, count: ids.length };
  } catch (e) {
    return {
      ok: false,
      count: 0,
      error: e instanceof Error ? e.message : "Could not add those notes.",
    };
  }
}

// ---------------------------------------------------------------------------
// Device editing
// ---------------------------------------------------------------------------

const deviceEditSchema = z.object({
  serial_number: z.string().trim().min(1, "Serial number is required.").max(64),
  asset_tag: z.string().trim().max(64).nullish(),
  device_type: z.enum(["resident", "carer"]),
  role: z.string().trim().max(64).nullish(),
  assigned_name: z.string().trim().max(200).nullish(),
  condition: z.enum(["good", "damaged", "faulty", "lost"]),
  hardware_model: z.string().trim().max(120).nullish(),
});

export async function updateDevice(
  deviceId: string,
  input: unknown,
): Promise<{ ok: boolean; error?: string }> {
  try {
    await requireProfile();
    const id = z.string().uuid().parse(deviceId);
    const parsed = deviceEditSchema.parse(input);

    if (parsed.device_type === "carer" && !/^\d+$/.test(parsed.serial_number)) {
      return { ok: false, error: "Carer serial numbers must be numeric only." };
    }
    if (parsed.device_type === "resident" && !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(parsed.serial_number)) {
      return { ok: false, error: "Resident serial numbers must be alphanumeric." };
    }

    const supabase = await createClient();
    const { error } = await supabase
      .from("devices")
      .update({
        serial_number: parsed.serial_number,
        asset_tag: parsed.asset_tag || null,
        device_type: parsed.device_type,
        // The role column only applies to carer devices; the DB enforces this too.
        role: parsed.device_type === "carer" ? parsed.role || null : null,
        assigned_name: parsed.assigned_name || null,
        condition: parsed.condition,
        hardware_model: parsed.hardware_model || null,
      })
      .eq("id", id);

    if (error) {
      if (error.code === "23505") {
        return { ok: false, error: "That serial number or asset tag is already in use." };
      }
      if (error.code === "23514") {
        return { ok: false, error: "That serial number doesn't match the format for this device type." };
      }
      return { ok: false, error: readableError(error) };
    }

    revalidatePath(`/devices/${id}`);
    revalidatePath("/devices");
    return { ok: true };
  } catch (e) {
    if (e instanceof z.ZodError) return { ok: false, error: e.issues[0].message };
    return { ok: false, error: e instanceof Error ? e.message : "Could not save that device." };
  }
}

/**
 * Single-field update, backing the inline table editor.
 *
 * Only descriptive fields are editable this way. Serial number is excluded on
 * purpose: it is the identifier people scan and reconcile against, so changing
 * it belongs in the full edit dialog where the consequences are visible.
 * Status, site and the workflow dates are owned by the workflow actions.
 */
const INLINE_EDITABLE = {
  asset_tag: z.string().trim().max(64).nullable(),
  device_type: z.enum(["resident", "carer"]),
  role: z.string().trim().max(64).nullable(),
  assigned_name: z.string().trim().max(200).nullable(),
  condition: z.enum(["good", "damaged", "faulty", "lost"]),
  hardware_model: z.string().trim().max(120).nullable(),
} as const;

export type InlineEditableField = keyof typeof INLINE_EDITABLE;

export async function updateDeviceField(input: {
  deviceId: string;
  field: string;
  value: string | null;
}): Promise<{ ok: boolean; error?: string }> {
  try {
    await requireProfile();
    const id = z.string().uuid().parse(input.deviceId);

    const field = input.field as InlineEditableField;
    if (!Object.prototype.hasOwnProperty.call(INLINE_EDITABLE, field)) {
      return { ok: false, error: "That field cannot be edited from the table." };
    }

    const raw = input.value === null ? null : input.value.trim() || null;
    const parsed = INLINE_EDITABLE[field].safeParse(raw);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0].message };
    }

    const supabase = await createClient();
    const patch: Record<string, unknown> = { [field]: parsed.data };

    // Role only applies to carer devices, so switching a device to Resident has
    // to clear it or the DB constraint rejects the write.
    if (field === "device_type" && parsed.data === "resident") {
      patch.role = null;
    }
    if (field === "role" && parsed.data !== null) {
      const { data: device } = await supabase
        .from("devices")
        .select("device_type")
        .eq("id", id)
        .maybeSingle();
      if (device?.device_type !== "carer") {
        return { ok: false, error: "Only carer devices can have a role." };
      }
    }

    const { error } = await supabase.from("devices").update(patch).eq("id", id);

    if (error) {
      if (error.code === "23505") {
        return { ok: false, error: "That asset tag is already used by another device." };
      }
      if (error.code === "23514") {
        // Overwhelmingly this is a type switch colliding with the serial format
        // rule, which is worth naming rather than reporting generically.
        if (field === "device_type") {
          return {
            ok: false,
            error:
              parsed.data === "carer"
                ? "This device's serial number isn't numeric, so it can't become a carer device. Change the serial first."
                : "This device's serial number isn't valid for a resident device. Change the serial first.",
          };
        }
        return { ok: false, error: "That value breaks a validation rule for this device type." };
      }
      return { ok: false, error: readableError(error) };
    }

    revalidatePath("/devices");
    revalidatePath(`/devices/${id}`);
    return { ok: true };
  } catch (e) {
    if (e instanceof z.ZodError) return { ok: false, error: e.issues[0].message };
    return { ok: false, error: e instanceof Error ? e.message : "Could not save that change." };
  }
}

export async function createDevice(input: unknown): Promise<{ ok: boolean; id?: string; error?: string }> {
  try {
    await requireProfile();
    const parsed = deviceEditSchema.parse(input);

    const supabase = await createClient();
    const { data, error } = await supabase
      .from("devices")
      .insert({
        serial_number: parsed.serial_number,
        asset_tag: parsed.asset_tag || null,
        device_type: parsed.device_type,
        role: parsed.device_type === "carer" ? parsed.role || null : null,
        assigned_name: parsed.assigned_name || null,
        condition: parsed.condition,
        hardware_model: parsed.hardware_model || null,
      })
      .select("id")
      .single();

    if (error) {
      if (error.code === "23505") {
        return { ok: false, error: "That serial number or asset tag already exists." };
      }
      if (error.code === "23514") {
        return {
          ok: false,
          error:
            parsed.device_type === "carer"
              ? "Carer serial numbers must be numeric only."
              : "Resident serial numbers must be alphanumeric.",
        };
      }
      return { ok: false, error: readableError(error) };
    }

    refresh();
    return { ok: true, id: data.id };
  } catch (e) {
    if (e instanceof z.ZodError) return { ok: false, error: e.issues[0].message };
    return { ok: false, error: e instanceof Error ? e.message : "Could not create that device." };
  }
}

export async function deleteDevices(deviceIds: string[]): Promise<{ ok: boolean; error?: string }> {
  try {
    await requireAdmin();
    const ids = uuidList.parse(deviceIds);

    const supabase = await createClient();
    const { error } = await supabase.from("devices").delete().in("id", ids);
    if (error) return { ok: false, error: readableError(error) };

    refresh();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Could not delete those devices." };
  }
}

// ---------------------------------------------------------------------------
// Select-all-filtered
// ---------------------------------------------------------------------------

const SELECT_ALL_CAP = 5000;

/**
 * Returns every device matching the current filters, so "select all filtered"
 * can act on rows beyond the visible page. Capped so a mis-click can't queue
 * the entire fleet by accident.
 */
export async function selectAllFiltered(
  searchParams: RawSearchParams,
): Promise<{ ok: boolean; devices: unknown[]; truncated: boolean; total: number; error?: string }> {
  try {
    await requireProfile();
    const filters = parseFilters(searchParams);

    const supabase = await createClient();
    let query = supabase
      .from("devices")
      .select(
        "id, serial_number, asset_tag, device_type, status, condition, assigned_name, site:sites(name)",
        { count: "exact" },
      );
    query = applyFilters(query as never, filters) as typeof query;

    const { data, error, count } = await query
      .order("serial_number", { ascending: true })
      .range(0, SELECT_ALL_CAP - 1);

    if (error) return { ok: false, devices: [], truncated: false, total: 0, error: readableError(error) };

    const total = count ?? data?.length ?? 0;
    return {
      ok: true,
      devices: data ?? [],
      truncated: total > SELECT_ALL_CAP,
      total,
    };
  } catch (e) {
    return {
      ok: false,
      devices: [],
      truncated: false,
      total: 0,
      error: e instanceof Error ? e.message : "Could not select those devices.",
    };
  }
}
