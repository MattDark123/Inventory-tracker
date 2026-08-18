import type {
  DeviceCondition,
  DeviceStatus,
  DeviceType,
  HistoryEvent,
} from "@/lib/types";

export const DEVICE_STATUSES: { value: DeviceStatus; label: string; hint: string }[] = [
  { value: "in_office", label: "In Office", hint: "In stock, ready to allocate" },
  { value: "allocated", label: "Allocated", hint: "Assigned to a site, pending shipment" },
  { value: "shipped", label: "Shipped", hint: "At site, on loan" },
  { value: "returned", label: "Returned", hint: "Sent back, pending receipt" },
];

export const STATUS_LABEL: Record<DeviceStatus, string> = {
  in_office: "In Office",
  allocated: "Allocated",
  shipped: "Shipped",
  returned: "Returned",
};

/** Tailwind classes per status, used by the status badge. */
export const STATUS_STYLE: Record<DeviceStatus, string> = {
  in_office:
    "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700",
  allocated:
    "bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950 dark:text-amber-200 dark:border-amber-900",
  shipped:
    "bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-950 dark:text-blue-200 dark:border-blue-900",
  returned:
    "bg-violet-100 text-violet-800 border-violet-200 dark:bg-violet-950 dark:text-violet-200 dark:border-violet-900",
};

export const DEVICE_TYPES: { value: DeviceType; label: string }[] = [
  { value: "carer", label: "Carer" },
  { value: "resident", label: "Resident" },
];

export const TYPE_LABEL: Record<DeviceType, string> = {
  carer: "Carer",
  resident: "Resident",
};

export const CONDITIONS: { value: DeviceCondition; label: string }[] = [
  { value: "good", label: "Good" },
  { value: "damaged", label: "Damaged" },
  { value: "faulty", label: "Faulty" },
  { value: "lost", label: "Lost/Missing" },
];

export const CONDITION_LABEL: Record<DeviceCondition, string> = {
  good: "Good",
  damaged: "Damaged",
  faulty: "Faulty",
  lost: "Lost/Missing",
};

export const CONDITION_STYLE: Record<DeviceCondition, string> = {
  good: "bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950 dark:text-emerald-200 dark:border-emerald-900",
  damaged:
    "bg-orange-100 text-orange-800 border-orange-200 dark:bg-orange-950 dark:text-orange-200 dark:border-orange-900",
  faulty:
    "bg-red-100 text-red-800 border-red-200 dark:bg-red-950 dark:text-red-200 dark:border-red-900",
  lost: "bg-zinc-900 text-zinc-100 border-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-300",
};

/**
 * Preset roles offered in the dropdown. The column is free text, so anything
 * typed under "Other" is stored verbatim and shows up in the filter list.
 */
export const ROLE_PRESETS = [
  "RN",
  "EN",
  "AIN",
  "Carer",
  "Allied Health",
] as const;

export const ROLE_DESCRIPTIONS: Record<string, string> = {
  RN: "Registered Nurse",
  EN: "Enrolled Nurse",
  AIN: "Assistant in Nursing",
  Carer: "Carer",
  "Allied Health": "Allied Health Specialist",
};

export const HISTORY_LABEL: Record<HistoryEvent, string> = {
  created: "Created",
  allocated: "Allocated to site",
  shipped: "Shipped",
  returned: "Returned from site",
  receipted: "Receipted into stock",
  unallocated: "Allocation cancelled",
  updated: "Details updated",
  note_added: "Note added",
  imported: "Imported",
};

/** Which bulk action each status is eligible for. Mirrors the SQL guards. */
export const ALLOWED_FROM: Record<
  "allocate" | "ship" | "return" | "receipt" | "unallocate",
  DeviceStatus[]
> = {
  allocate: ["in_office", "allocated"],
  ship: ["allocated"],
  return: ["shipped"],
  receipt: ["returned", "shipped"],
  unallocate: ["allocated"],
};

export const PAGE_SIZES = [25, 50, 100, 250] as const;
export const DEFAULT_PAGE_SIZE = 50;

/** Columns the user can sort by, guarded server-side against injection. */
export const SORTABLE_COLUMNS = [
  "serial_number",
  "asset_tag",
  "device_type",
  "role",
  "assigned_name",
  "status",
  "date_allocated",
  "date_shipped",
  "expected_return_date",
  "date_returned",
  "condition",
  "hardware_model",
  "updated_at",
] as const;

export type SortableColumn = (typeof SORTABLE_COLUMNS)[number];
