"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient, requireAdmin } from "@/lib/supabase/server";

const roleSchema = z.object({
  label: z.string().trim().min(1, "Role name is required.").max(64),
  description: z.string().trim().max(200).nullish(),
  sort_order: z.coerce.number().int().min(0).max(9999).default(100),
  is_active: z.boolean().default(true),
});

function readable(error: { message: string }) {
  return error.message.replace(/^.*?:\s*/, "").trim() || "Something went wrong.";
}

export async function createRole(input: unknown): Promise<{ ok: boolean; error?: string }> {
  try {
    await requireAdmin();
    const parsed = roleSchema.parse(input);

    const supabase = await createClient();
    const { error } = await supabase.from("device_roles").insert({
      label: parsed.label,
      description: parsed.description || null,
      sort_order: parsed.sort_order,
      is_active: parsed.is_active,
    });

    if (error) {
      if (error.code === "23505") return { ok: false, error: "That role already exists." };
      return { ok: false, error: readable(error) };
    }

    revalidatePath("/admin/settings");
    revalidatePath("/devices");
    return { ok: true };
  } catch (e) {
    if (e instanceof z.ZodError) return { ok: false, error: e.issues[0].message };
    return { ok: false, error: e instanceof Error ? e.message : "Could not create that role." };
  }
}

export async function updateRole(
  roleId: string,
  input: unknown,
): Promise<{ ok: boolean; error?: string }> {
  try {
    await requireAdmin();
    const id = z.string().uuid().parse(roleId);
    const parsed = roleSchema.parse(input);

    const supabase = await createClient();

    // Renaming a role should carry the devices already carrying it, otherwise
    // the rename would silently orphan them under the old text.
    const { data: existing } = await supabase
      .from("device_roles")
      .select("label")
      .eq("id", id)
      .maybeSingle();

    const { error } = await supabase
      .from("device_roles")
      .update({
        label: parsed.label,
        description: parsed.description || null,
        sort_order: parsed.sort_order,
        is_active: parsed.is_active,
      })
      .eq("id", id);

    if (error) {
      if (error.code === "23505") return { ok: false, error: "That role name is already in use." };
      return { ok: false, error: readable(error) };
    }

    if (existing?.label && existing.label.toLowerCase() !== parsed.label.toLowerCase()) {
      const { error: renameError } = await supabase
        .from("devices")
        .update({ role: parsed.label })
        .eq("role", existing.label);
      if (renameError) {
        return {
          ok: false,
          error: `Role renamed, but the devices using it could not be updated: ${readable(renameError)}`,
        };
      }
    }

    revalidatePath("/admin/settings");
    revalidatePath("/devices");
    return { ok: true };
  } catch (e) {
    if (e instanceof z.ZodError) return { ok: false, error: e.issues[0].message };
    return { ok: false, error: e instanceof Error ? e.message : "Could not save that role." };
  }
}

/**
 * Removes a role from the picker. Devices already carrying it keep the value —
 * deleting a role must not rewrite history, so the label survives on the device
 * and still shows in filters.
 */
export async function deleteRole(roleId: string): Promise<{ ok: boolean; inUse: number; error?: string }> {
  try {
    await requireAdmin();
    const id = z.string().uuid().parse(roleId);

    const supabase = await createClient();
    const { data: role } = await supabase
      .from("device_roles")
      .select("label")
      .eq("id", id)
      .maybeSingle();

    let inUse = 0;
    if (role?.label) {
      const { count } = await supabase
        .from("devices")
        .select("id", { count: "exact", head: true })
        .eq("role", role.label);
      inUse = count ?? 0;
    }

    const { error } = await supabase.from("device_roles").delete().eq("id", id);
    if (error) return { ok: false, inUse: 0, error: readable(error) };

    revalidatePath("/admin/settings");
    revalidatePath("/devices");
    return { ok: true, inUse };
  } catch (e) {
    return {
      ok: false,
      inUse: 0,
      error: e instanceof Error ? e.message : "Could not delete that role.",
    };
  }
}

/**
 * Columns every user sees by default. Individuals can still hide or show
 * columns for themselves; this only sets the starting point.
 */
export async function setDefaultColumns(columns: string[]): Promise<{ ok: boolean; error?: string }> {
  try {
    const profile = await requireAdmin();
    const value = z.array(z.string().max(64)).max(50).parse(columns);

    const supabase = await createClient();
    const { error } = await supabase.from("app_settings").upsert(
      {
        key: "default_columns",
        value,
        updated_at: new Date().toISOString(),
        updated_by: profile.id,
      },
      { onConflict: "key" },
    );

    if (error) return { ok: false, error: readable(error) };

    revalidatePath("/admin/settings");
    revalidatePath("/devices");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Could not save those columns." };
  }
}
