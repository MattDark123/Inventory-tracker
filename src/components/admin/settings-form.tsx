"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { setDefaultLoanDays } from "@/server/actions/sites";

export function SettingsForm({ defaultLoanDays }: { defaultLoanDays: number }) {
  const router = useRouter();
  const [days, setDays] = useState(String(defaultLoanDays));
  const [pending, setPending] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    const result = await setDefaultLoanDays(Number(days));
    setPending(false);

    if (!result.ok) {
      toast.error(result.error ?? "Could not save that setting.");
      return;
    }
    toast.success("Default loan period updated");
    router.refresh();
  }

  return (
    <Card className="max-w-lg">
      <CardHeader>
        <CardTitle className="text-base">Default loan period</CardTitle>
        <CardDescription>
          How long a device is expected to stay at a site. Shipping a device sets its expected
          return date to this many days ahead. Individual sites can override it, and so can a single
          shipment.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="flex items-end gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="loan-days">Days</Label>
            <Input
              id="loan-days"
              type="number"
              min={1}
              max={3650}
              value={days}
              onChange={(e) => setDays(e.target.value)}
              className="w-32"
            />
          </div>
          <Button type="submit" disabled={pending || !days}>
            {pending && <Loader2 className="h-4 w-4 animate-spin" />}
            Save
          </Button>
        </form>
        <p className="mt-3 text-xs text-muted-foreground">
          Changing this affects devices shipped from now on. Devices already out keep the return
          date they were given.
        </p>
      </CardContent>
    </Card>
  );
}
