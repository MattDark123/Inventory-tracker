"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, Lock, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { updateDeviceField } from "@/server/actions/devices";

export type EditorOption = { value: string; label: string; hint?: string };

/**
 * A table cell that becomes an editor on double-click.
 *
 * Saving is optimistic: the new value paints immediately and only rolls back if
 * the server rejects it. On a table where someone is correcting twenty models
 * in a row, waiting for a round trip per cell would be the slow part.
 */
export function EditableCell({
  deviceId,
  field,
  value,
  display,
  options,
  allowCustom,
  placeholder,
  disabled,
  disabledReason,
  align = "left",
}: {
  deviceId: string;
  field: string;
  value: string | null;
  display: React.ReactNode;
  /** Present for enum-ish fields; absent means free text. */
  options?: EditorOption[];
  /** Lets a select also accept a typed value not in the list (roles). */
  allowCustom?: boolean;
  placeholder?: string;
  disabled?: boolean;
  disabledReason?: string;
  align?: "left" | "right";
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? "");
  const [pending, setPending] = useState(false);
  const [optimistic, setOptimistic] = useState<React.ReactNode | null>(null);
  const [custom, setCustom] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const selectRef = useRef<HTMLSelectElement | null>(null);

  useEffect(() => {
    if (!editing) return;
    // Focus lands on whichever editor actually rendered.
    const target = options && !custom ? selectRef.current : inputRef.current;
    target?.focus();
    if (target instanceof HTMLInputElement) target.select();
  }, [editing, options, custom]);

  // A fresh value arriving from the server supersedes the optimistic paint.
  // Adjusted during render rather than in an effect: the real value and the
  // optimistic one must never both be on screen, even for a frame.
  const [syncedValue, setSyncedValue] = useState(value);
  if (value !== syncedValue) {
    setSyncedValue(value);
    setOptimistic(null);
  }

  function open() {
    if (disabled || pending) return;
    // Seed the editor here rather than in an effect, so it opens already
    // holding the current value instead of blank for one frame.
    setDraft(value ?? "");
    setCustom(Boolean(value) && Boolean(options) && !options!.some((o) => o.value === value));
    setEditing(true);
  }

  async function commit(next: string) {
    const cleaned = next.trim();
    const current = value ?? "";

    setEditing(false);
    if (cleaned === current) return;

    const label = options?.find((o) => o.value === cleaned)?.label ?? cleaned;
    setOptimistic(
      cleaned ? <span className="text-sm">{label}</span> : <span className="text-muted-foreground">—</span>,
    );
    setPending(true);

    const result = await updateDeviceField({
      deviceId,
      field,
      value: cleaned || null,
    });

    setPending(false);

    if (!result.ok) {
      setOptimistic(null);
      toast.error(result.error ?? "Could not save that change.");
      return;
    }

    router.refresh();
  }

  if (disabled) {
    return (
      <div
        className="group/cell flex items-center gap-1.5"
        title={disabledReason}
        aria-label={disabledReason}
      >
        {display}
        {disabledReason && (
          <Lock className="h-3 w-3 shrink-0 opacity-0 transition-opacity group-hover/cell:opacity-40" />
        )}
      </div>
    );
  }

  if (!editing) {
    return (
      <div
        onDoubleClick={open}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === "F2") {
            e.preventDefault();
            open();
          }
        }}
        tabIndex={0}
        role="button"
        aria-label={`Edit ${field.replace(/_/g, " ")}. Double-click or press Enter.`}
        className={cn(
          "-mx-1 flex cursor-text items-center gap-1.5 rounded px-1 py-0.5 outline-none",
          "hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring",
          align === "right" && "justify-end",
        )}
      >
        {optimistic ?? display}
        {pending && <Loader2 className="h-3 w-3 shrink-0 animate-spin opacity-60" />}
      </div>
    );
  }

  if (options && !custom) {
    return (
      <div className="-mx-1 flex items-center gap-1">
        <select
          ref={selectRef}
          value={draft}
          onChange={(e) => {
            if (e.target.value === "__custom__") {
              setCustom(true);
              setDraft("");
              return;
            }
            void commit(e.target.value);
          }}
          onBlur={() => setEditing(false)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              setEditing(false);
            }
          }}
          className="h-8 w-full min-w-[8rem] rounded-md border border-input bg-background px-2 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-ring"
        >
          <option value="">—</option>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
          {allowCustom && <option value="__custom__">Other…</option>}
        </select>
      </div>
    );
  }

  return (
    <div className="-mx-1 flex items-center gap-1">
      <Input
        ref={inputRef}
        value={draft}
        placeholder={placeholder}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => void commit(draft)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            void commit(draft);
          }
          if (e.key === "Escape") {
            e.preventDefault();
            setEditing(false);
          }
        }}
        className="h-8 min-w-[8rem] text-sm"
      />
      <button
        type="button"
        // onMouseDown so the click registers before the input's blur fires.
        onMouseDown={(e) => {
          e.preventDefault();
          void commit(draft);
        }}
        className="rounded p-1 text-muted-foreground hover:text-foreground"
        aria-label="Save"
      >
        <Check className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onMouseDown={(e) => {
          e.preventDefault();
          setEditing(false);
        }}
        className="rounded p-1 text-muted-foreground hover:text-foreground"
        aria-label="Cancel"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
