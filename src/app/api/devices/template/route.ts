import { NextResponse, type NextRequest } from "next/server";
import { getProfile } from "@/lib/supabase/server";
import { toCsv } from "@/lib/utils";

/**
 * The canonical import layout. Column names here match the importer's primary
 * aliases exactly, so a file built from this template maps itself with no
 * manual work on the mapping screen.
 */
const HEADERS = [
  "Serial Number",
  "Device Type",
  "Asset Tag",
  "Role",
  "Assigned Name",
  "Site",
  "Condition",
  "Model",
  "Notes",
];

/** Example rows showing both device populations and the serial-format rules. */
const EXAMPLES = [
  ["5000123", "Carer", "AT-C00123", "RN", "", "", "Good", "iPad 9th Gen", ""],
  ["5000124", "Carer", "AT-C00124", "Allied Health", "", "", "Good", "iPad 9th Gen", "Charger missing"],
  ["RES-00042A", "Resident", "AT-R00042", "", "", "", "Good", "Samsung Tab A8", ""],
  ["RES-00043B", "Resident", "", "", "", "", "Damaged", "Lenovo Tab M10", "Cracked screen"],
];

export async function GET(request: NextRequest) {
  const profile = await getProfile();
  if (!profile) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }

  // ?examples=1 includes sample rows. The default is headers only, so nobody
  // fills in a template and imports the examples along with their own devices.
  const withExamples = request.nextUrl.searchParams.get("examples") === "1";

  // Leading BOM so Excel on Windows opens the UTF-8 correctly.
  const body = `﻿${toCsv(HEADERS, withExamples ? EXAMPLES : [])}\r\n`;
  const filename = withExamples
    ? "device-import-example.csv"
    : "device-import-template.csv";

  return new NextResponse(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
