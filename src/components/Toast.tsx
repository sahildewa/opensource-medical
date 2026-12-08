import { useEffect, useState } from "react";
import { TriangleAlert } from "lucide-react";

const TOAST_EVENT = "medistore:toast";

type ToastItem = { id: number; message: string };

/** Show a short error toast at the top of the screen. */
export function notifyError(message: string): void {
  if (!message) return;
  window.dispatchEvent(new CustomEvent<string>(TOAST_EVENT, { detail: message }));
}

export function Toaster() {
  const [items, setItems] = useState<ToastItem[]>([]);

  useEffect(() => {
    const onToast = (event: Event) => {
      const message = (event as CustomEvent<string>).detail;
      if (!message) return;
      const item = { id: Date.now() + Math.random(), message };
      setItems((current) => [...current.slice(-2), item]);
      window.setTimeout(() => {
        setItems((current) => current.filter((entry) => entry.id !== item.id));
      }, 4000);
    };
    window.addEventListener(TOAST_EVENT, onToast);
    return () => window.removeEventListener(TOAST_EVENT, onToast);
  }, []);

  if (items.length === 0) return null;

  return (
    <div
      aria-live="assertive"
      className="pointer-events-none fixed inset-x-0 top-3 z-[60] flex flex-col items-center gap-2 px-4 no-print"
    >
      {items.map((item) => (
        <div
          key={item.id}
          role="status"
          className="pointer-events-auto flex max-w-md items-start gap-2 rounded-xl border border-danger/30 bg-danger px-3 py-2 text-sm font-medium text-white shadow-lg"
        >
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>{item.message}</span>
        </div>
      ))}
    </div>
  );
}
