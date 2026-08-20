"use client";

import Papa from "papaparse";

export type ParsedSheet = {
  headers: string[];
  rows: Record<string, string>[];
};

export class UploadParseError extends Error {}

/** A .xlsx is a ZIP; every one starts with these two bytes. */
const ZIP_MAGIC = [0x50, 0x4b];
/** Legacy .xls (OLE2 compound file). */
const OLE_MAGIC = [0xd0, 0xcf, 0x11, 0xe0];

async function sniff(file: File): Promise<"xlsx" | "xls" | "text"> {
  const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  if (ZIP_MAGIC.every((b, i) => head[i] === b)) return "xlsx";
  if (OLE_MAGIC.every((b, i) => head[i] === b)) return "xls";
  return "text";
}

/**
 * Reads a spreadsheet or delimited text file into headers + rows.
 *
 * The file is sniffed by its actual bytes rather than its extension. An .xlsx
 * renamed to .csv used to sail past the extension check and get parsed as text,
 * which produced a "header" of ZIP binary rather than an error — the failure
 * this function exists to make impossible.
 */
export async function parseUpload(file: File): Promise<ParsedSheet> {
  const kind = await sniff(file);

  if (kind === "xls") {
    throw new UploadParseError(
      "This is an old-format .xls file. Open it in Excel and use Save As to make it .xlsx or .csv, then try again.",
    );
  }

  const sheet = kind === "xlsx" ? await parseWorkbook(file) : await parseText(file);

  if (sheet.headers.length === 0) {
    throw new UploadParseError("No column headings were found. The first row must name the columns.");
  }
  if (sheet.rows.length === 0) {
    throw new UploadParseError("The file has column headings but no data rows underneath them.");
  }

  return sheet;
}

/** exceljs is ~1MB, so it only loads when an actual spreadsheet turns up. */
async function parseWorkbook(file: File): Promise<ParsedSheet> {
  const ExcelJS = await import("exceljs");
  const workbook = new ExcelJS.Workbook();

  try {
    await workbook.xlsx.load(await file.arrayBuffer());
  } catch {
    throw new UploadParseError(
      "That file could not be read as a spreadsheet. If it came from another system, try re-saving it as CSV.",
    );
  }

  const worksheet = workbook.worksheets.find((ws) => ws.rowCount > 0);
  if (!worksheet) throw new UploadParseError("That workbook has no sheets with any data in them.");

  const headers: string[] = [];
  const rows: Record<string, string>[] = [];

  worksheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    // exceljs values are 1-indexed with a leading undefined.
    const values = (row.values as unknown[]).slice(1);

    if (rowNumber === 1) {
      values.forEach((v, i) => {
        headers[i] = cellToString(v).trim() || `Column ${i + 1}`;
      });
      return;
    }

    const record: Record<string, string> = {};
    let hasContent = false;
    headers.forEach((header, i) => {
      const text = cellToString(values[i]).trim();
      record[header] = text;
      if (text) hasContent = true;
    });
    if (hasContent) rows.push(record);
  });

  return { headers: headers.filter(Boolean), rows };
}

async function parseText(file: File): Promise<ParsedSheet> {
  const text = await file.text();

  // A stray control byte means this is binary masquerading as text.
  if (/[\x00-\x08\x0e-\x1f]/.test(text.slice(0, 4096))) {
    throw new UploadParseError(
      "That file isn't readable as text. Save it as .csv or .xlsx and try again.",
    );
  }

  return new Promise((resolve, reject) => {
    Papa.parse<Record<string, string>>(text, {
      header: true,
      skipEmptyLines: "greedy",
      transformHeader: (h) => h.trim(),
      complete: (parsed) => {
        const headers = (parsed.meta.fields ?? []).filter(Boolean);
        resolve({ headers, rows: parsed.data });
      },
      error: (error: Error) =>
        reject(new UploadParseError(`Could not read that file: ${error.message}`)),
    });
  });
}

/** Dates and formulas need coercing to the plain text the importer expects. */
function cellToString(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (value instanceof Date) return value.toISOString().slice(0, 10);

  if (typeof value === "object") {
    const v = value as Record<string, unknown>;
    if (typeof v.text === "string") return v.text;
    if (typeof v.result === "string" || typeof v.result === "number") return String(v.result);
    if (typeof v.hyperlink === "string" && typeof v.text === "string") return v.text;
    if (Array.isArray(v.richText)) {
      return v.richText.map((part) => (part as { text?: string }).text ?? "").join("");
    }
  }

  return String(value);
}
