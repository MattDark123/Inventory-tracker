import { NextResponse, type NextRequest } from "next/server";
import { createClient, getProfile } from "@/lib/supabase/server";
import { applyFilters, parseFilters, type RawSearchParams } from "@/lib/device-filters";
import {
  CONDITION_LABEL,
  STATUS_LABEL,
  TYPE_LABEL,
} from "@/lib/constants";
import type { DeviceRow } from "@/lib/types";
import { csvRows, toCsv } from "@/lib/utils";

const HEADERS = [
  "Serial Number",
  "Asset Tag",
  "Device Type",
  "Role",
  "Assigned Name",
  "Site / Location",
  "Status",
  "Date Allocated",
  "Date Shipped",
  "Expected Return Date",
  "Date Returned",
  "Date Receipted",
  "Condition",
  "Model",
  "Latest Note",
  "Date Updated",
];

/** PostgREST caps a single response; page through so 10k rows export fully. */
const CHUNK = 1000;

export async function GET(request: NextRequest) {
  const profile = await getProfile();
  if (!profile) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }

  const params: RawSearchParams = Object.fromEntries(request.nextUrl.searchParams.entries());
  const filters = parseFilters(params);
  const supabase = await createClient();

  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      // BOM so Excel opens UTF-8 correctly on Windows.
      controller.enqueue(encoder.encode("﻿"));
      controller.enqueue(encoder.encode(`${toCsv(HEADERS, [])}\r\n`));

      let offset = 0;

      try {
        for (;;) {
          let query = supabase.from("devices").select("*, site:sites(name)");
          query = applyFilters(query as never, filters) as typeof query;

          const { data, error } = await query
            .order(filters.sort, { ascending: filters.dir === "asc", nullsFirst: false })
            .order("id", { ascending: true })
            .range(offset, offset + CHUNK - 1);

          if (error) throw new Error(error.message);
          const rows = (data ?? []) as unknown as DeviceRow[];
          if (rows.length === 0) break;

          const body = csvRows(
            rows.map((row) => [
              row.serial_number,
              row.asset_tag,
              TYPE_LABEL[row.device_type],
              row.role,
              row.assigned_name,
              row.site?.name,
              STATUS_LABEL[row.status],
              row.date_allocated,
              row.date_shipped,
              row.expected_return_date,
              row.date_returned,
              row.date_receipted,
              CONDITION_LABEL[row.condition],
              row.hardware_model,
              row.latest_note,
              row.updated_at,
            ]),
          );

          controller.enqueue(encoder.encode(`${body}\r\n`));

          if (rows.length < CHUNK) break;
          offset += CHUNK;
        }
      } catch (e) {
        controller.enqueue(
          encoder.encode(`\r\nExport failed: ${e instanceof Error ? e.message : "unknown error"}`),
        );
      }

      controller.close();
    },
  });

  const stamp = new Date().toISOString().slice(0, 10);

  return new NextResponse(stream, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="devices-${stamp}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
