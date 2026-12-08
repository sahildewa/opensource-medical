import { useEffect, useRef, useState } from "react";
import { Camera, CameraOff } from "lucide-react";
import { Button, Modal } from "./ui";

type Detected = { rawValue: string };
type DetectorLike = {
  detect: (source: HTMLVideoElement) => Promise<Detected[]>;
};
type DetectorCtor = new (options?: { formats?: string[] }) => DetectorLike;

export function CameraScanner({
  open,
  onClose,
  onScan,
}: {
  open: boolean;
  onClose: () => void;
  onScan: (code: string) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const onScanRef = useRef(onScan);
  const onCloseRef = useRef(onClose);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    onScanRef.current = onScan;
    onCloseRef.current = onClose;
  }, [onScan, onClose]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    let timer: number | undefined;

    async function start() {
      await Promise.resolve();
      if (cancelled) return;
      const ctor = (window as unknown as { BarcodeDetector?: DetectorCtor })
        .BarcodeDetector;
      if (!ctor) {
        setError(
          "This browser does not expose the camera barcode API. Use a USB/Bluetooth scanner in the search box, or Chrome/Edge on a device that supports BarcodeDetector."
        );
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment" },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        const detector = new ctor({
          formats: [
            "ean_13",
            "ean_8",
            "code_128",
            "code_39",
            "qr_code",
            "data_matrix",
            "upc_a",
            "upc_e",
          ],
        });
        timer = window.setInterval(async () => {
          if (!videoRef.current) return;
          try {
            const codes = await detector.detect(videoRef.current);
            if (codes[0]?.rawValue) {
              onScanRef.current(codes[0].rawValue);
              onCloseRef.current();
            }
          } catch {
            // A frame can fail while focus/exposure settles; keep scanning.
          }
        }, 450);
      } catch {
        setError(
          "Camera permission was denied or no camera is available. A USB/Bluetooth scanner works anywhere."
        );
      }
    }

    void start();
    return () => {
      cancelled = true;
      if (timer) window.clearInterval(timer);
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    };
  }, [open]);

  return (
    <Modal open={open} onClose={onClose} title="Scan barcode">
      {error ? (
        <div className="space-y-4 text-sm text-muted">
          <div className="flex items-start gap-2 rounded-xl border border-warn/20 bg-warn-soft p-3 text-warn">
            <CameraOff className="mt-0.5 h-4 w-4 shrink-0" />
            <p>{error}</p>
          </div>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="relative overflow-hidden rounded-xl bg-ink">
            <video
              ref={videoRef}
              muted
              playsInline
              className="aspect-[4/3] w-full object-cover"
            />
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="h-24 w-64 rounded-xl border-2 border-white/80" />
            </div>
            <div className="absolute left-2 top-2 flex items-center gap-1 rounded-full bg-black/50 px-2 py-1 text-[10px] text-white">
              <Camera className="h-3 w-3" /> Point at the barcode
            </div>
          </div>
          <p className="text-xs text-muted">
            Hold steady. The scanner reads EAN, UPC, Code128 and GS1 DataMatrix
            barcodes. If your device has no camera support, type the code into the
            search box.
          </p>
        </div>
      )}
    </Modal>
  );
}
