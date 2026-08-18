import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { createClient, getProfile } from "@/lib/supabase/server";
import type { DeviceHistoryRow, DeviceNote, DeviceRow } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { DeviceDetail } from "@/components/devices/device-detail";

type PageProps = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: PageProps) {
  const { id } = await params;
  const supabase = await createClient();
  const { data } = await supabase.from("devices").select("serial_number").eq("id", id).maybeSingle();
  return { title: data ? `${data.serial_number} · Inventory Tracker` : "Device · Inventory Tracker" };
}

export default async function DeviceDetailPage({ params }: PageProps) {
  const { id } = await params;

  // A malformed id would make Postgres error rather than return empty.
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    notFound();
  }

  const supabase = await createClient();

  const [deviceResult, notesResult, historyResult, profile] = await Promise.all([
    supabase.from("devices").select("*, site:sites(id, name)").eq("id", id).maybeSingle(),
    supabase
      .from("device_notes")
      .select("*, author:profiles(full_name, email)")
      .eq("device_id", id)
      .order("created_at", { ascending: false }),
    supabase
      .from("device_history")
      .select(
        "*, actor:profiles(full_name, email), from_site:sites!device_history_from_site_id_fkey(name), to_site:sites!device_history_to_site_id_fkey(name)",
      )
      .eq("device_id", id)
      .order("created_at", { ascending: false })
      .limit(200),
    getProfile(),
  ]);

  if (!deviceResult.data) notFound();

  return (
    <div className="space-y-4 p-3 sm:p-4">
      <Button variant="ghost" size="sm" className="-ml-2 gap-1.5" asChild>
        <Link href="/devices">
          <ArrowLeft className="h-4 w-4" />
          All devices
        </Link>
      </Button>

      <DeviceDetail
        device={deviceResult.data as unknown as DeviceRow}
        notes={(notesResult.data ?? []) as unknown as DeviceNote[]}
        history={(historyResult.data ?? []) as unknown as DeviceHistoryRow[]}
        canDelete={profile?.role === "admin"}
      />
    </div>
  );
}
