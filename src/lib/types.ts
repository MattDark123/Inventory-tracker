export type DeviceType = "resident" | "carer";
export type DeviceStatus = "in_office" | "allocated" | "shipped" | "returned";
export type DeviceCondition = "good" | "damaged" | "faulty" | "lost";
export type AppRole = "admin" | "standard";

export type HistoryEvent =
  | "created"
  | "allocated"
  | "shipped"
  | "returned"
  | "receipted"
  | "unallocated"
  | "updated"
  | "note_added"
  | "imported";

export type Profile = {
  id: string;
  email: string;
  full_name: string | null;
  role: AppRole;
  is_active: boolean;
  created_at: string;
};

export type Site = {
  id: string;
  name: string;
  code: string | null;
  address: string | null;
  contact_name: string | null;
  contact_phone: string | null;
  is_office: boolean;
  is_active: boolean;
  default_loan_days: number | null;
  created_at: string;
  updated_at: string;
};

export type Device = {
  id: string;
  serial_number: string;
  asset_tag: string | null;
  device_type: DeviceType;
  role: string | null;
  assigned_name: string | null;
  site_id: string | null;
  status: DeviceStatus;
  date_allocated: string | null;
  date_shipped: string | null;
  expected_return_date: string | null;
  date_returned: string | null;
  date_receipted: string | null;
  condition: DeviceCondition;
  hardware_model: string | null;
  created_at: string;
  updated_at: string;
};

/** A device row joined with its site name, as rendered in the main table. */
export type DeviceRow = Device & {
  site: { id: string; name: string } | null;
  latest_note: string | null;
};

export type DeviceNote = {
  id: string;
  device_id: string;
  body: string;
  created_at: string;
  created_by: string | null;
  author: { full_name: string | null; email: string } | null;
};

export type DeviceHistoryRow = {
  id: number;
  device_id: string;
  event_type: HistoryEvent;
  from_status: DeviceStatus | null;
  to_status: DeviceStatus | null;
  from_site_id: string | null;
  to_site_id: string | null;
  changes: Record<string, { from: unknown; to: unknown }> | null;
  detail: string | null;
  actor_id: string | null;
  created_at: string;
  actor: { full_name: string | null; email: string } | null;
  from_site: { name: string } | null;
  to_site: { name: string } | null;
};

export type SavedView = {
  id: string;
  owner_id: string;
  name: string;
  is_shared: boolean;
  filters: Record<string, string | string[]>;
  created_at: string;
};

/** Per-device outcome returned by every bulk workflow function. */
export type WorkflowResult = {
  device_id: string;
  serial_number: string;
  ok: boolean;
  message: string | null;
};

/** One row of resolve_scans(): device_id is null when the code matched nothing. */
export type ScanResolution = {
  code: string;
  device_id: string | null;
  serial_number: string | null;
  asset_tag: string | null;
  device_type: DeviceType | null;
  status: DeviceStatus | null;
  condition: DeviceCondition | null;
  assigned_name: string | null;
  site_name: string | null;
  matched_on: "serial_number" | "asset_tag" | null;
};

export type OutstandingDevice = {
  device_id: string;
  serial_number: string;
  asset_tag: string | null;
  device_type: DeviceType;
  status: DeviceStatus;
  assigned_name: string | null;
  expected_return_date: string | null;
  days_overdue: number;
};

export type DashboardSummary = {
  total: number;
  by_status: Partial<Record<DeviceStatus, number>>;
  by_type: Partial<Record<DeviceType, number>>;
  by_condition: Partial<Record<DeviceCondition, number>>;
  overdue: number;
  due_this_week: number;
  by_site: {
    id: string;
    name: string;
    is_office: boolean;
    total: number;
    shipped: number;
    allocated: number;
    returned: number;
    overdue: number;
  }[];
  recent_activity: {
    id: number;
    event_type: HistoryEvent;
    created_at: string;
    serial_number: string;
    actor_name: string | null;
  }[];
};
