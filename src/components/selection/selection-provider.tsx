"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import type { DeviceCondition, DeviceStatus, DeviceType } from "@/lib/types";

/**
 * A device sitting in the selection queue. Deliberately a flat snapshot rather
 * than a live row: the queue is built up over minutes of scanning, and we want
 * it to survive navigation between /devices and /scan.
 */
export type SelectedDevice = {
  id: string;
  serial_number: string;
  asset_tag: string | null;
  device_type: DeviceType;
  status: DeviceStatus;
  condition: DeviceCondition;
  assigned_name: string | null;
  site_name: string | null;
};

type SelectionContextValue = {
  items: SelectedDevice[];
  ids: string[];
  count: number;
  has: (id: string) => boolean;
  add: (device: SelectedDevice) => { added: boolean };
  addMany: (devices: SelectedDevice[]) => { added: number; duplicates: number };
  remove: (id: string) => void;
  toggle: (device: SelectedDevice) => void;
  clear: () => void;
  /** Drops ids that a bulk action has just consumed. */
  removeMany: (ids: string[]) => void;
  hydrated: boolean;
};

const SelectionContext = createContext<SelectionContextValue | null>(null);

const STORAGE_KEY = "inventory-tracker:selection";

export function SelectionProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<SelectedDevice[]>([]);
  const [hydrated, setHydrated] = useState(false);

  // Restore after mount so the server and client render the same empty queue.
  // This has to be an effect: sessionStorage does not exist during SSR, and
  // seeding it in a lazy initialiser would make the first client render
  // disagree with the server's HTML.
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        // eslint-disable-next-line react-hooks/set-state-in-effect -- see above
        if (Array.isArray(parsed)) setItems(parsed as SelectedDevice[]);
      }
    } catch {
      // Corrupt or unavailable storage is not worth failing the page over.
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch {
      // Quota exceeded on a very large queue: keep working in memory.
    }
  }, [items, hydrated]);

  const idSet = useMemo(() => new Set(items.map((i) => i.id)), [items]);

  const has = useCallback((id: string) => idSet.has(id), [idSet]);

  const add = useCallback((device: SelectedDevice) => {
    let added = false;
    setItems((prev) => {
      if (prev.some((i) => i.id === device.id)) return prev;
      added = true;
      return [...prev, device];
    });
    return { added };
  }, []);

  const addMany = useCallback((devices: SelectedDevice[]) => {
    let added = 0;
    let duplicates = 0;
    setItems((prev) => {
      const seen = new Set(prev.map((i) => i.id));
      const next = [...prev];
      for (const d of devices) {
        if (seen.has(d.id)) {
          duplicates++;
          continue;
        }
        seen.add(d.id);
        next.push(d);
        added++;
      }
      return next;
    });
    return { added, duplicates };
  }, []);

  const remove = useCallback((id: string) => {
    setItems((prev) => prev.filter((i) => i.id !== id));
  }, []);

  const removeMany = useCallback((ids: string[]) => {
    const drop = new Set(ids);
    setItems((prev) => prev.filter((i) => !drop.has(i.id)));
  }, []);

  const toggle = useCallback((device: SelectedDevice) => {
    setItems((prev) =>
      prev.some((i) => i.id === device.id)
        ? prev.filter((i) => i.id !== device.id)
        : [...prev, device],
    );
  }, []);

  const clear = useCallback(() => setItems([]), []);

  const value = useMemo<SelectionContextValue>(
    () => ({
      items,
      ids: items.map((i) => i.id),
      count: items.length,
      has,
      add,
      addMany,
      remove,
      removeMany,
      toggle,
      clear,
      hydrated,
    }),
    [items, has, add, addMany, remove, removeMany, toggle, clear, hydrated],
  );

  return <SelectionContext.Provider value={value}>{children}</SelectionContext.Provider>;
}

export function useSelection() {
  const ctx = useContext(SelectionContext);
  if (!ctx) throw new Error("useSelection must be used inside a SelectionProvider");
  return ctx;
}
