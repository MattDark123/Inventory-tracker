"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient, requireAdmin } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Invites a user by email. There is no public sign-up: accounts exist only
 * because an admin created one, which matters for a database holding resident
 * names.
 */
export async function inviteUser(input: {
  email: string;
  fullName: string;
  role: "admin" | "standard";
}): Promise<{ ok: boolean; error?: string }> {
  try {
    await requireAdmin();

    const email = z.string().trim().email("Enter a valid email address.").parse(input.email);
    const fullName = z.string().trim().max(120).parse(input.fullName);
    const role = z.enum(["admin", "standard"]).parse(input.role);

    const admin = createAdminClient();
    const origin = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";

    const { error } = await admin.auth.admin.inviteUserByEmail(email, {
      // handle_new_user() reads these when it creates the profile row.
      data: { full_name: fullName || email.split("@")[0], role },
      redirectTo: `${origin}/auth/callback?next=/dashboard`,
    });

    if (error) {
      if (error.message.toLowerCase().includes("already been registered")) {
        return { ok: false, error: "That email already has an account." };
      }
      return { ok: false, error: error.message };
    }

    revalidatePath("/admin/users");
    return { ok: true };
  } catch (e) {
    if (e instanceof z.ZodError) return { ok: false, error: e.issues[0].message };
    return { ok: false, error: e instanceof Error ? e.message : "Could not send that invite." };
  }
}

export async function setUserRole(
  userId: string,
  role: "admin" | "standard",
): Promise<{ ok: boolean; error?: string }> {
  try {
    const me = await requireAdmin();
    const id = z.string().uuid().parse(userId);

    // Guard against an admin demoting themselves out of the admin screens.
    if (id === me.id && role !== "admin") {
      return { ok: false, error: "You can't remove your own admin access." };
    }

    const supabase = await createClient();
    const { error } = await supabase.from("profiles").update({ role }).eq("id", id);
    if (error) return { ok: false, error: error.message };

    revalidatePath("/admin/users");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Could not change that role." };
  }
}

export async function setUserActive(
  userId: string,
  isActive: boolean,
): Promise<{ ok: boolean; error?: string }> {
  try {
    const me = await requireAdmin();
    const id = z.string().uuid().parse(userId);

    if (id === me.id && !isActive) {
      return { ok: false, error: "You can't deactivate your own account." };
    }

    const supabase = await createClient();
    const { error } = await supabase.from("profiles").update({ is_active: isActive }).eq("id", id);
    if (error) return { ok: false, error: error.message };

    revalidatePath("/admin/users");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Could not update that user." };
  }
}
