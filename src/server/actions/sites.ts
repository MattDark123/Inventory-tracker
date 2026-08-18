"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient, requireAdmin } from "@/lib/supabase/server";

const siteSchema = z.object({
  name: z.string().trim().min(1, "Site name is required.").max(120),
  code: z.string().trim().max(20).nullish(),
  address: z.string().trim().max(300).nullish(),
  contact_name: z.string().trim().max(120).nullish(),
  contact_phone: z.string().trim().max(40).nullish(),
  default_loan_days: z.coerce.number().int().min(1).max(3650).nullish(),
  is_active: z.boolean().default(true),
});

function clean(input: z.infer<typeof siteSchema>) {
  return {
    name: input.name,
    code: input.code || null,
    address: input.address || null,
    contact_name: input.contact_name || null,
    contact_phone: input.contact_phone || null,
    default_loan_days: input.default_loan_days || null,
    is_active: input.is_active,
  };
}

export async function createSite(input: unknown): Promise<{ ok: boolean; error?: string }> {
  try {
    await requireAdmin();
    const parsed = siteSchema.parse(input);

    const supabase = await createClient();
    const { error } = await supabase.from("sites").insert(clean(parsed));

    if (error) {
      if (error.code === "23505") return { ok: false, error: "A site with that name already exists." };
      return { ok: false, error: error.message };
    }

    revalidatePath("/sites");
    revalidatePath("/dashboard");
    return { ok: true };
  } catch (e) {
    if (e instanceof z.ZodError) return { ok: false, error: e.issues[0].message };
    return { ok: false, error: e instanceof Error ? e.message : "Could not create that site." };
  }
}

export async function updateSite(
  siteId: string,
  input: unknown,
): Promise<{ ok: boolean; error?: string }> {
  try {
    await requireAdmin();
    const id = z.string().uuid().parse(siteId);
    const parsed = siteSchema.parse(input);

    const supabase = await createClient();
    const { error } = await supabase.from("sites").update(clean(parsed)).eq("id", id);

    if (error) {
      if (error.code === "23505") return { ok: false, error: "A site with that name already exists." };
      return { ok: false, error: error.message };
    }

    revalidatePath("/sites");
    revalidatePath("/dashboard");
    return { ok: true };
  } catch (e) {
    if (e instanceof z.ZodError) return { ok: false, error: e.issues[0].message };
    return { ok: false, error: e instanceof Error ? e.message : "Could not save that site." };
  }
}

export async function deleteSite(siteId: string): Promise<{ ok: boolean; error?: string }> {
  try {
    await requireAdmin();
    const id = z.string().uuid().parse(siteId);

    const supabase = await createClient();
    const { data: site } = await supabase
      .from("sites")
      .select("is_office")
      .eq("id", id)
      .maybeSingle();

    if (site?.is_office) {
      return { ok: false, error: "The office site cannot be deleted — receipting depends on it." };
    }

    const { error } = await supabase.from("sites").delete().eq("id", id);

    if (error) {
      // FK is ON DELETE RESTRICT, so a site holding devices can't vanish.
      if (error.code === "23503") {
        return {
          ok: false,
          error:
            "This site still has devices assigned to it. Receipt them back into stock first, or deactivate the site instead.",
        };
      }
      return { ok: false, error: error.message };
    }

    revalidatePath("/sites");
    revalidatePath("/dashboard");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Could not delete that site." };
  }
}

export async function setDefaultLoanDays(days: number): Promise<{ ok: boolean; error?: string }> {
  try {
    const profile = await requireAdmin();
    const value = z.number().int().min(1).max(3650).parse(days);

    const supabase = await createClient();
    const { error } = await supabase
      .from("app_settings")
      .upsert(
        { key: "default_loan_days", value, updated_at: new Date().toISOString(), updated_by: profile.id },
        { onConflict: "key" },
      );

    if (error) return { ok: false, error: error.message };

    revalidatePath("/admin/settings");
    return { ok: true };
  } catch (e) {
    if (e instanceof z.ZodError) return { ok: false, error: e.issues[0].message };
    return { ok: false, error: e instanceof Error ? e.message : "Could not save that setting." };
  }
}
