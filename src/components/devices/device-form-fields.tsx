"use client";

import { useState } from "react";
import { CONDITIONS, DEVICE_TYPES, ROLE_DESCRIPTIONS, ROLE_PRESETS } from "@/lib/constants";
import type { DeviceCondition, DeviceType } from "@/lib/types";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export type DeviceFormValues = {
  serial_number: string;
  asset_tag: string;
  device_type: DeviceType;
  role: string;
  assigned_name: string;
  condition: DeviceCondition;
  hardware_model: string;
};

export const EMPTY_DEVICE: DeviceFormValues = {
  serial_number: "",
  asset_tag: "",
  device_type: "carer",
  role: "",
  assigned_name: "",
  condition: "good",
  hardware_model: "",
};

const OTHER = "__other__";

export function DeviceFormFields({
  values,
  onChange,
  idPrefix = "device",
  roles,
}: {
  values: DeviceFormValues;
  onChange: (next: DeviceFormValues) => void;
  idPrefix?: string;
  /** Admin-managed roles. Falls back to the built-in presets if none exist. */
  roles?: string[];
}) {
  const roleOptions = roles && roles.length ? roles : [...ROLE_PRESETS];

  // "Other" keeps the free-text box open even when the typed value is blank.
  const [roleIsCustom, setRoleIsCustom] = useState(
    () => Boolean(values.role) && !roleOptions.includes(values.role),
  );

  function set<K extends keyof DeviceFormValues>(key: K, value: DeviceFormValues[K]) {
    onChange({ ...values, [key]: value });
  }

  const serialHint =
    values.device_type === "carer"
      ? "Carer serials are numeric only."
      : "Resident serials may contain letters and numbers.";

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-type`}>Device type</Label>
        <Select
          value={values.device_type}
          onValueChange={(v) => {
            const next = v as DeviceType;
            // Role only applies to carer devices.
            onChange({ ...values, device_type: next, role: next === "carer" ? values.role : "" });
          }}
        >
          <SelectTrigger id={`${idPrefix}-type`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {DEVICE_TYPES.map((t) => (
              <SelectItem key={t.value} value={t.value}>
                {t.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-serial`}>Serial number</Label>
        <Input
          id={`${idPrefix}-serial`}
          value={values.serial_number}
          onChange={(e) => set("serial_number", e.target.value)}
          className="font-mono"
          inputMode={values.device_type === "carer" ? "numeric" : "text"}
          autoComplete="off"
          required
        />
        <p className="text-xs text-muted-foreground">{serialHint}</p>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-asset`}>Asset tag / barcode ID</Label>
        <Input
          id={`${idPrefix}-asset`}
          value={values.asset_tag}
          onChange={(e) => set("asset_tag", e.target.value)}
          className="font-mono"
          autoComplete="off"
          placeholder="Only if different from the serial"
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-model`}>Model</Label>
        <Input
          id={`${idPrefix}-model`}
          value={values.hardware_model}
          onChange={(e) => set("hardware_model", e.target.value)}
          placeholder="e.g. iPad 9th Gen"
          autoComplete="off"
        />
      </div>

      {values.device_type === "carer" && (
        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-role`}>Role</Label>
          <Select
            value={roleIsCustom ? OTHER : values.role || ""}
            onValueChange={(v) => {
              if (v === OTHER) {
                setRoleIsCustom(true);
                set("role", "");
              } else {
                setRoleIsCustom(false);
                set("role", v);
              }
            }}
          >
            <SelectTrigger id={`${idPrefix}-role`}>
              <SelectValue placeholder="Choose a role…" />
            </SelectTrigger>
            <SelectContent>
              {roleOptions.map((r) => (
                <SelectItem key={r} value={r}>
                  {r}
                  {ROLE_DESCRIPTIONS[r] && r !== ROLE_DESCRIPTIONS[r] && (
                    <span className="ml-1.5 text-xs text-muted-foreground">
                      {ROLE_DESCRIPTIONS[r]}
                    </span>
                  )}
                </SelectItem>
              ))}
              <SelectItem value={OTHER}>Other…</SelectItem>
            </SelectContent>
          </Select>

          {roleIsCustom && (
            <Input
              value={values.role}
              onChange={(e) => set("role", e.target.value)}
              placeholder="Type the role"
              className="mt-1.5"
              autoFocus
            />
          )}
        </div>
      )}

      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-assigned`}>Assigned name</Label>
        <Input
          id={`${idPrefix}-assigned`}
          value={values.assigned_name}
          onChange={(e) => set("assigned_name", e.target.value)}
          placeholder="Optional"
          autoComplete="off"
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-condition`}>Condition</Label>
        <Select
          value={values.condition}
          onValueChange={(v) => set("condition", v as DeviceCondition)}
        >
          <SelectTrigger id={`${idPrefix}-condition`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {CONDITIONS.map((c) => (
              <SelectItem key={c.value} value={c.value}>
                {c.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}
