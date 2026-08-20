# Inventory Tracker

Device inventory and allocation tracking for an aged care project — replacing a
ServiceNow-based process for roughly 10,000 devices across Australian sites.

Devices are allocated to a site, shipped, used for about a month, returned,
receipted back into stock, and reallocated. This app tracks that cycle, keeps a
full audit trail per device, and works on a phone in a storeroom as well as on a
desktop in the office.

## Stack

| Layer | Choice | Why |
|---|---|---|
| Frontend + API | Next.js (App Router) | Server Components keep the 10k-row table fast; Server Actions remove a hand-written API layer |
| Database, auth, storage | Supabase (Postgres) | Managed Postgres with row-level security, so access control lives in the database rather than in app code that could be bypassed |
| Hosting | Vercel | Zero server management; nothing to patch |
| UI | shadcn/ui + Tailwind CSS v4 | Owned component source rather than a dependency to fight |
| Barcode decoding | Native `BarcodeDetector`, falling back to `@zxing/browser` | Asset labels are 1D (Code 128/39). ZXing decodes those properly; `html5-qrcode` is QR-first |

## Getting started

### 1. Create the Supabase project

Create a project at [supabase.com](https://supabase.com), then apply the
migrations in order. Either use the Supabase CLI:

```bash
supabase link --project-ref <your-project-ref>
supabase db push
```

…or paste each file in `supabase/migrations/` into the SQL editor, oldest first.

For a local development database with demo data:

```bash
supabase start
supabase db reset   # applies migrations, then supabase/seed.sql (1,000 demo devices)
```

### 2. Configure the environment

```bash
cp .env.example .env.local
```

| Variable | Where to find it |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase → Project Settings → API |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Same page. Safe to expose; RLS constrains it |
| `SUPABASE_SERVICE_ROLE_KEY` | Same page. **Server-side only — it bypasses RLS.** Used solely to invite users |
| `NEXT_PUBLIC_SITE_URL` | `http://localhost:3000` locally, your Vercel URL in production |

### 3. Run it

```bash
npm install
npm run dev
```

### 4. Create the first account

There is no public sign-up — this database holds resident names, so accounts
exist only because an admin created one.

Create the first user in Supabase → Authentication → Users → *Add user*. **The
first account to be created automatically becomes an admin**, so the deployment
is never locked out of its own admin screens. Everyone after that is a standard
user until an admin promotes them, under *Users* in the profile menu.

### 5. Deploy

Import the repository into Vercel and add the same four environment variables
(setting `NEXT_PUBLIC_SITE_URL` to the deployed URL). In Supabase →
Authentication → URL Configuration, add your Vercel URL to the redirect
allow-list so email sign-in links resolve.

## The data model

```
profiles        one per auth user; role is 'admin' or 'standard'
sites           managed list of locations; exactly one is flagged as the office
devices         the fleet
device_notes    append-only note log, one row per note
device_history  append-only audit trail, one row per event
saved_views     stored filter sets
app_settings    global defaults (loan period)
```

### Device statuses

Four states, cycling continuously:

```
in_office ──allocate──▶ allocated ──ship──▶ shipped ──return──▶ returned
    ▲                                                               │
    └──────────────────────── receipt ──────────────────────────────┘
```

Receipting is recorded as an **event**, not a resting state: it moves a device
from `returned` back to `in_office` and stamps `date_receipted`. A separate
"Receipted" status would have been a synonym for "In Office" and would have made
"is this device available?" ambiguous.

Two deliberate leniencies:

- A device can be receipted directly from `shipped`, for when a box arrives at
  the office without anyone having marked it returned at site. The history
  records that it skipped the return step.
- A device can be re-allocated from `allocated` to a different site without
  being un-allocated first.

### Notable columns

- **Serial number** — `citext`, unique. A `CHECK` constraint enforces numeric-only
  for carer devices and alphanumeric for resident devices. To relax this, edit
  `devices_serial_format` in the first migration.
- **Asset tag** — the value on the barcode label when it differs from the serial.
  Scanning matches against either column.
- **Role** — plain text, carer devices only (enforced by constraint). The picker
  is driven by the admin-managed `device_roles` table (Settings → Device roles),
  with free text still available under "Other". The column stays free text
  deliberately: retiring a role from the picker must not rewrite the devices
  that already carry it.
- **Expected return date** — set on shipping. Precedence: an explicit
  per-shipment override, then the site's `default_loan_days`, then the global
  setting (30 days).
- **`latest_note`** — a denormalised copy of the most recent note, maintained by
  trigger, so the main table can show and filter on it without an N+1 query. The
  notes themselves live in `device_notes` and are never overwritten.
- **`search_text`** — a generated column concatenating serial, asset tag,
  assigned name and model, behind a single trigram index. See *Performance*.

## Security model

Access control lives in Postgres, not in the app:

- **Anonymous callers see nothing.** Every table has RLS enabled with no policy
  for `anon`.
- **Standard users** run the entire device workflow — scan, allocate, ship,
  return, receipt, edit devices, add notes.
- **Admins** additionally manage users, sites, settings and CSV imports.
- **The audit trail is not writable through the API.** `device_history` has no
  insert, update or delete policy at all. Rows appear only via the
  `SECURITY DEFINER` workflow functions and the device triggers, so no client
  can forge or erase history.
- **Notes are append-only** and must be attributed to the authenticated user;
  a spoofed `created_by` is rejected by policy.
- **Users cannot promote themselves.** The self-service update policy pins
  `role` and `is_active` to their current values.

All of this is exercised by `supabase/tests/02_rls.sql`.

### Why the workflow runs in the database

Each transition (`allocate_devices`, `ship_devices`, `return_devices`,
`receipt_devices`, …) is a Postgres function taking an array of device ids.
A bulk action on 500 devices is therefore one transaction that either fully
applies or fully rolls back, and the audit rows are written in the same
transaction as the state change — they cannot drift apart. A dropped phone
connection mid-scan cannot half-apply a batch.

Each function returns a row per device with `ok` and a `message`, so partial
success is reported honestly: the UI lists exactly which devices were skipped
and why, and leaves them in the selection queue to deal with separately.

## Scanning

Three input methods feed one shared **selection queue**, which survives
navigation between screens (held in `sessionStorage`):

- **Phone camera** — native `BarcodeDetector` where available (Android Chrome),
  falling back to ZXing (iOS Safari). Decodes Code 128, Code 39, Code 93,
  Codabar, EAN, ITF, UPC, QR and Data Matrix.
- **USB / Bluetooth scanners** — these act as keyboards, firing a rapid burst of
  keystrokes ending in Enter. A focused input catches the normal case; a global
  listener with a keystroke-timing heuristic (60 ms between keys) catches scans
  when focus has drifted onto a button, so a scan is never silently lost.
- **Pasted list** — for a packing list emailed from site.

Every scan gives audible and haptic feedback, duplicate reads within 1.5 s are
suppressed, and an unrecognised code raises a visible error naming the code
rather than failing silently.

### Receipting reconciliation

`/scan/receipt` is the one screen that works from the other direction: pick a
site, and it lists every device the system believes is still out there. Scan the
box in, and whatever is left unscanned stays on screen as outstanding, with days
overdue. Those can be flagged with a dated note — and optionally marked
Lost/Missing — so nothing disappears quietly between sessions.

## Performance

Table state (filters, sort, page) lives in the URL, so every view is shareable
and bookmarkable — which is what the saved views are built from. Filtering,
sorting and pagination all happen in Postgres; the browser never holds 10,000
rows.

Measured on a 10,000 device fleet (3,000 out at site), via
`./scripts/test-db.sh`:

| Operation | Time |
|---|---|
| Filtered + sorted + paginated table page | 3.1 ms |
| Overdue count | 0.07 ms |
| Free-text search, no match (worst case) | 0.04 ms |
| Free-text search, partial serial | 0.29 ms |
| Exact row count for pagination | 1.5 ms |
| Scan resolution (serial or asset tag) | 1.0 ms |
| Dashboard aggregate | 13 ms |
| Bulk receipt of 3,000 devices, one transaction | 783 ms |

One finding worth recording: the searchable columns are `citext`, and
`gin_trgm_ops` is defined over `text`. A trigram index placed directly on a
`citext` column builds without complaint and is then **never used** — the
planner cannot match `citext ~~* citext` to a text operator class. The first
version of this schema had three such indexes consuming 8.5 MB with an
`idx_scan` of zero. They are replaced by the generated `search_text` column and
a single working index, which is what takes worst-case search from 12.8 ms to
0.04 ms.

## Editing

Descriptive fields are editable inline: double-click a cell (or focus it and
press Enter) to get a text box or dropdown, Enter to save, Escape to cancel.
Saves are optimistic, so correcting a run of models doesn't wait on a round trip
per cell.

Three groups of fields are deliberately not editable this way:

- **Serial Number** is locked. It's the identifier people scan and reconcile
  against, so changing it belongs in the full edit dialog where the consequences
  are in view.
- **Status and Site** move through Allocate / Ship / Return / Receipt. Hovering
  shows a lock and says so.
- **The workflow dates** are stamped by those same actions.

Every inline edit lands in the device's history like any other change.

## Admin configuration

*Settings* (admin only) covers:

- **Default loan period** — the fallback for the expected return date.
- **Device roles** — add, rename, reorder or retire the roles offered for carer
  devices. Renaming a role updates every device currently using it; deleting one
  only removes it from the picker, leaving the devices that carry it untouched.
  Unticking "show in the dropdown" retires a role more reversibly.
- **Default table columns** — which columns the devices table starts with.
  Individuals can still set their own from the Columns menu; this only sets the
  starting point for anyone who hasn't.

## Importing from ServiceNow

*Import* (admin only) accepts **.csv and .xlsx**, guesses the column mapping
from the header names, and shows a preview before committing.

Two templates are downloadable from the import screen: a blank one, and one with
worked examples. Their headings match the importer's primary aliases exactly, so
a file built from either maps itself with no manual work.

Files are identified by their **content, not their extension**. An earlier
version trusted the `.csv` filter on the file picker, so an `.xlsx` selected by
hand was read as text and produced a column named after the ZIP header —
`PK...[Content_Types].xml` — rather than an error. Uploads are now sniffed by
their magic bytes, and anything unreadable is rejected with a message saying
what to do about it.

- **Serial Number** and **Device Type** are required; everything else optional.
- Device Type is matched leniently (Carer/Staff, Resident/Client).
- Devices are matched on serial number, so re-running the same file updates
  rather than duplicating. Updates touch descriptive fields only — never status,
  site or dates, which belong to the workflow.
- Site names must already exist under *Sites*; unmatched names are reported
  rather than silently dropped.
- Rows that fail validation are listed individually with the reason and line
  number, and the rest of the file still imports.

Imported devices land in office stock so their audit trail starts clean.

CSV export is available from the devices table and honours the current filters.

## Testing

TypeScript can verify the app; it cannot verify a state machine or an RLS
policy. Those are tested directly against Postgres:

```bash
npm run typecheck
npm run lint
npm run build

./scripts/test-db.sh          # needs a local Postgres
```

`supabase/tests/` contains:

| File | Covers |
|---|---|
| `00_harness.sql` | Minimal stand-in for the Supabase `auth` schema and roles |
| `01_workflow.sql` | Full loan cycle, loan-period precedence, invalid transitions, constraints, audit trail |
| `02_rls.sql` | 12 assertions: anon isolation, deactivated users, audit immutability, privilege boundaries |
| `03_scale.sql` | 10,000 devices with query plans for every hot path |
| `04_roles_and_inline_edit.sql` | Admin-only role management, inline field edits, template rows against the constraints |

## Project layout

```
src/
  app/
    (app)/            authenticated screens
      dashboard/      counts by status, per-site table, overdue, recent activity
      devices/        main table + device detail
      scan/           scanning console; scan/receipt for reconciliation
      sites/          site management
      import/         CSV import (admin)
      admin/          users, settings (admin)
    api/devices/export/   streaming CSV export
    login/, auth/     authentication
  components/
    devices/          table, toolbar, filters, detail, forms
    scan/             camera scanner, HID capture hooks
    selection/        shared selection queue and bulk actions
    sites/, import/, admin/, layout/, ui/
  lib/
    supabase/         browser, server, admin and middleware clients
    device-filters.ts filter parsing and PostgREST query building
  server/actions/     server actions (devices, sites, users, import)
supabase/
  migrations/         schema, RLS, workflow functions
  tests/              SQL test suite
  seed.sql            demo data for local development
```

## Things deliberately left out

- **Offline scanning.** The queue survives navigation but not a lost connection;
  each scan needs a round trip to resolve the code. Worth revisiting if sites
  have poor signal.
- **Shipments as first-class records.** Receipting reconciles by site, which
  satisfies the "flag what didn't come back" requirement without another table.
  If one site ever has two shipments in flight simultaneously, this needs
  revisiting.
- **Per-site user permissions.** Any signed-in user can act on any device.
