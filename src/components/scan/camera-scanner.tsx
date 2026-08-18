"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, CameraOff, Loader2, SwitchCamera } from "lucide-react";
import { Button } from "@/components/ui/button";

type BarcodeDetectorLike = {
  detect: (source: CanvasImageSource) => Promise<{ rawValue: string }[]>;
};

type BarcodeDetectorCtor = {
  new (options?: { formats?: string[] }): BarcodeDetectorLike;
  getSupportedFormats?: () => Promise<string[]>;
};

/** Asset labels are overwhelmingly 1D; QR and Data Matrix are included anyway. */
const NATIVE_FORMATS = [
  "code_128",
  "code_39",
  "code_93",
  "codabar",
  "ean_13",
  "ean_8",
  "itf",
  "upc_a",
  "upc_e",
  "qr_code",
  "data_matrix",
];

export function CameraScanner({
  onScan,
  active,
  onActiveChange,
}: {
  onScan: (code: string) => void;
  active: boolean;
  onActiveChange: (active: boolean) => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const zxingControlsRef = useRef<{ stop: () => void } | null>(null);
  const onScanRef = useRef(onScan);

  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<"environment" | "user">("environment");
  const [engine, setEngine] = useState<"native" | "zxing" | null>(null);

  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  const stop = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    zxingControlsRef.current?.stop();
    zxingControlsRef.current = null;

    for (const track of streamRef.current?.getTracks() ?? []) track.stop();
    streamRef.current = null;

    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const start = useCallback(async () => {
    setError(null);
    setStarting(true);

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("This browser cannot access the camera.");
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: facingMode },
          // Enough resolution to resolve a Code 128 label at arm's length.
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });

      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) throw new Error("Camera preview is not ready.");

      video.srcObject = stream;
      video.setAttribute("playsinline", "true");
      await video.play();

      const Detector = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor })
        .BarcodeDetector;

      if (Detector) {
        // Native path: hardware accelerated, and noticeably better on Android.
        const supported = (await Detector.getSupportedFormats?.()) ?? NATIVE_FORMATS;
        const formats = NATIVE_FORMATS.filter((f) => supported.includes(f));
        const detector = new Detector({ formats: formats.length ? formats : undefined });
        setEngine("native");

        const tick = async () => {
          if (!videoRef.current || videoRef.current.readyState < 2) {
            rafRef.current = requestAnimationFrame(tick);
            return;
          }
          try {
            const codes = await detector.detect(videoRef.current);
            for (const code of codes) {
              if (code.rawValue) onScanRef.current(code.rawValue);
            }
          } catch {
            // Individual frame failures are routine; keep scanning.
          }
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      } else {
        // Fallback for iOS Safari and older browsers.
        const { BrowserMultiFormatReader } = await import("@zxing/browser");
        const { DecodeHintType, BarcodeFormat } = await import("@zxing/library");

        const hints = new Map();
        hints.set(DecodeHintType.POSSIBLE_FORMATS, [
          BarcodeFormat.CODE_128,
          BarcodeFormat.CODE_39,
          BarcodeFormat.CODE_93,
          BarcodeFormat.CODABAR,
          BarcodeFormat.EAN_13,
          BarcodeFormat.EAN_8,
          BarcodeFormat.ITF,
          BarcodeFormat.UPC_A,
          BarcodeFormat.UPC_E,
          BarcodeFormat.QR_CODE,
          BarcodeFormat.DATA_MATRIX,
        ]);
        hints.set(DecodeHintType.TRY_HARDER, true);

        const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanSuccess: 300 });
        setEngine("zxing");

        zxingControlsRef.current = await reader.decodeFromStream(stream, video, (result) => {
          if (result) onScanRef.current(result.getText());
        });
      }

      setStarting(false);
    } catch (e) {
      stop();
      setStarting(false);
      const message =
        e instanceof DOMException && e.name === "NotAllowedError"
          ? "Camera access was blocked. Allow it in your browser settings, then try again."
          : e instanceof DOMException && e.name === "NotFoundError"
            ? "No camera was found on this device."
            : e instanceof Error
              ? e.message
              : "Could not start the camera.";
      setError(message);
      onActiveChange(false);
    }
  }, [facingMode, stop, onActiveChange]);

  // Starting the camera is exactly what an effect is for: subscribing to an
  // external system. start() reports its progress through state, which the
  // rule cannot distinguish from derived state.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- see above
    if (active) void start();
    else stop();
    return stop;
  }, [active, start, stop]);

  // Release the camera when the tab goes to the background.
  useEffect(() => {
    function onVisibility() {
      if (document.hidden && active) onActiveChange(false);
    }
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [active, onActiveChange]);

  if (!active) {
    return (
      <div className="space-y-2">
        <Button onClick={() => onActiveChange(true)} className="h-12 w-full gap-2 text-base">
          <Camera className="h-5 w-5" />
          Start camera scanner
        </Button>
        {error && (
          <p className="rounded-md border border-destructive/40 bg-destructive/5 p-2 text-sm text-destructive">
            {error}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="relative overflow-hidden rounded-xl border bg-black">
        <video
          ref={videoRef}
          className="aspect-[4/3] w-full object-cover"
          muted
          playsInline
          autoPlay
        />

        {/* Aiming guide. Purely visual: decoding uses the whole frame. */}
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="scan-reticle h-24 w-4/5 rounded-lg border-2 border-white/80" />
        </div>

        {starting && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/60 text-white">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
        )}

        <div className="absolute bottom-2 right-2 flex gap-2">
          <Button
            variant="secondary"
            size="icon"
            onClick={() => setFacingMode((m) => (m === "environment" ? "user" : "environment"))}
            aria-label="Switch camera"
          >
            <SwitchCamera className="h-4 w-4" />
          </Button>
          <Button
            variant="secondary"
            size="icon"
            onClick={() => onActiveChange(false)}
            aria-label="Stop camera"
          >
            <CameraOff className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <p className="text-center text-xs text-muted-foreground">
        Hold the barcode inside the frame.
        {engine === "zxing" && " Using the software decoder on this browser."}
      </p>
    </div>
  );
}
