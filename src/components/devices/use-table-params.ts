"use client";

import { useCallback, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { buildSearchParams } from "@/lib/device-filters";

/**
 * All table state (filters, sort, page) lives in the URL. That makes every
 * view shareable and bookmarkable, which is what "saved views" are built on.
 */
export function useTableParams() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();

  const setParams = useCallback(
    (
      updates: Record<string, string | string[] | null>,
      options: { resetPage?: boolean } = {},
    ) => {
      const next = buildSearchParams(searchParams, updates, options);
      startTransition(() => {
        router.replace(`${pathname}?${next.toString()}`, { scroll: false });
      });
    },
    [router, pathname, searchParams],
  );

  const clearAll = useCallback(() => {
    startTransition(() => router.replace(pathname, { scroll: false }));
  }, [router, pathname]);

  const get = useCallback((key: string) => searchParams.get(key) ?? "", [searchParams]);

  const getMany = useCallback(
    (key: string) => {
      const raw = searchParams.get(key);
      return raw ? raw.split(",").filter(Boolean) : [];
    },
    [searchParams],
  );

  return { searchParams, setParams, clearAll, get, getMany, pending, pathname };
}
