"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DeviceFormFields,
  EMPTY_DEVICE,
  type DeviceFormValues,
} from "@/components/devices/device-form-fields";
import { createDevice } from "@/server/actions/devices";

export function NewDeviceDialog({
  open,
  onOpenChange,
  roles,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  roles: string[];
}) {
  const router = useRouter();
  const [values, setValues] = useState<DeviceFormValues>(EMPTY_DEVICE);
  const [pending, setPending] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    const result = await createDevice(values);
    setPending(false);

    if (!result.ok) {
      toast.error(result.error ?? "Could not create that device.");
      return;
    }

    toast.success(`${values.serial_number} added to stock`);
    setValues(EMPTY_DEVICE);
    onOpenChange(false);
    router.refresh();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <form onSubmit={submit} className="contents">
          <DialogHeader>
            <DialogTitle>New device</DialogTitle>
            <DialogDescription>
              It starts in office stock, ready to allocate. For bulk loading, use the Import screen
              instead.
            </DialogDescription>
          </DialogHeader>

          <div className="max-h-[60svh] overflow-y-auto px-0.5">
            <DeviceFormFields values={values} onChange={setValues} idPrefix="new" roles={roles} />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending || !values.serial_number.trim()}>
              {pending && <Loader2 className="h-4 w-4 animate-spin" />}
              Create device
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
