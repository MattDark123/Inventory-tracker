"use client";

import { useCallback, useEffect, useRef } from "react";

/**
 * Captures input from a USB/Bluetooth barcode scanner operating as a keyboard
 * (HID keyboard wedge). Those fire a burst of keydown events far faster than a
 * human types, terminated by Enter.
 *
 * The page also renders a focused text input, which handles the common case.
 * This hook is the safety net for when focus has drifted onto a button or the
 * body: without it, a scan would go nowhere and the operator would not know.
 */
export function useScanCapture({
  onScan,
  enabled = true,
  /** Max gap between keystrokes to still count as one machine-driven burst. */
  maxKeystrokeGapMs = 60,
  /** Shorter than this and it is almost certainly a stray keypress. */
  minLength = 3,
}: {
  onScan: (code: string) => void;
  enabled?: boolean;
  maxKeystrokeGapMs?: number;
  minLength?: number;
}) {
  const buffer = useRef("");
  const lastKeyAt = useRef(0);
  const onScanRef = useRef(onScan);

  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  useEffect(() => {
    if (!enabled) return;

    function handleKeyDown(event: KeyboardEvent) {
      // Let real form fields (including our own scan box) manage themselves.
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }

      if (event.ctrlKey || event.metaKey || event.altKey) return;

      const now = performance.now();
      const gap = now - lastKeyAt.current;

      if (event.key === "Enter") {
        const code = buffer.current.trim();
        buffer.current = "";
        if (code.length >= minLength) {
          event.preventDefault();
          onScanRef.current(code);
        }
        return;
      }

      // Any pause resets the buffer, so human keystrokes never accumulate
      // into a phantom scan.
      if (gap > maxKeystrokeGapMs) buffer.current = "";
      lastKeyAt.current = now;

      if (event.key.length === 1) buffer.current += event.key;
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [enabled, maxKeystrokeGapMs, minLength]);

  const reset = useCallback(() => {
    buffer.current = "";
  }, []);

  return { reset };
}

/**
 * Suppresses repeat reads of the same barcode. A camera decodes the same label
 * many times a second, and HID scanners often double-fire on a long press.
 */
export function useScanDeduper(windowMs = 1500) {
  const seen = useRef(new Map<string, number>());

  return useCallback(
    (code: string) => {
      const now = Date.now();
      const previous = seen.current.get(code);

      // Opportunistic cleanup so the map cannot grow without bound.
      if (seen.current.size > 500) {
        for (const [key, at] of seen.current) {
          if (now - at > windowMs) seen.current.delete(key);
        }
      }

      if (previous !== undefined && now - previous < windowMs) return false;
      seen.current.set(code, now);
      return true;
    },
    [windowMs],
  );
}

/** Short buzz + beep so the operator can keep their eyes on the box. */
export function useScanFeedback() {
  const audioContextRef = useRef<AudioContext | null>(null);

  return useCallback((kind: "success" | "error") => {
    if (typeof window === "undefined") return;

    if ("vibrate" in navigator) {
      navigator.vibrate(kind === "success" ? 40 : [60, 50, 60]);
    }

    try {
      audioContextRef.current ??= new (window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
      const ctx = audioContextRef.current;
      // Browsers suspend the context until a user gesture; scanning is one.
      if (ctx.state === "suspended") void ctx.resume();

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.frequency.value = kind === "success" ? 880 : 220;
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.18);

      osc.start();
      osc.stop(ctx.currentTime + 0.18);
    } catch {
      // Audio is a nicety; never let it break a scan.
    }
  }, []);
}
