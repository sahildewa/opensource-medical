import { useEffect, useState } from "react";
import { ShieldAlert } from "lucide-react";
import { api } from "../api";
import { useFieldErrors } from "../lib/formErrors";
import { notifyError } from "./Toast";
import { Button, ErrorBanner, Field, Input, Modal, Textarea } from "./ui";

export type ConfirmationInput = { secret: string; reason: string };

/**
 * One reusable confirmation for every sensitive action. It accepts the admin
 * password, and the manager passcode when one is configured. The server
 * verifies the secret again and records the method used in the audit log.
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  requireReason = true,
  allowPasscode = true,
  defaultReason = "",
  onClose,
  onConfirm,
}: {
  open: boolean;
  title: string;
  description?: string;
  confirmLabel?: string;
  requireReason?: boolean;
  allowPasscode?: boolean;
  defaultReason?: string;
  onClose: () => void;
  onConfirm: (input: ConfirmationInput) => Promise<void>;
}) {
  const [secret, setSecret] = useState("");
  const [reason, setReason] = useState(defaultReason);
  const [passcodeSet, setPasscodeSet] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { errors, show } = useFieldErrors();

  // Mount this dialog with a changing `key` when it opens, so each action gets
  // fresh fields without a reset effect. Only the passcode lookup happens here.
  useEffect(() => {
    if (!open || !allowPasscode) return;
    let alive = true;
    void api
      .get<{ passcodeSet: boolean }>("/confirm/status")
      .then((result) => {
        if (alive) setPasscodeSet(result.passcodeSet);
      })
      .catch(() => {
        if (alive) setPasscodeSet(null);
      });
    return () => {
      alive = false;
    };
  }, [open, allowPasscode]);

  async function submit() {
    const found: Record<string, string> = {};
    if (!secret.trim()) {
      found.secret = allowPasscode
        ? "Enter the admin password or manager passcode."
        : "Enter the admin password.";
    }
    if (requireReason && !reason.trim()) found.reason = "Enter a reason for this action.";
    if (!show(found)) return;
    setBusy(true);
    setError(null);
    try {
      await onConfirm({ secret: secret.trim(), reason: reason.trim() });
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Could not confirm this action";
      setError(message);
      notifyError(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={title}>
      <div className="space-y-3">
        {description ? (
          <div className="flex items-start gap-2 rounded-xl border border-warn/30 bg-warn-soft p-3 text-xs text-warn">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <p>{description}</p>
          </div>
        ) : null}

        <Field
          label={allowPasscode ? "Admin password or manager passcode" : "Admin password"}
          required
          hint={
            allowPasscode
              ? passcodeSet === null
                ? "Checking…"
                : passcodeSet
                  ? "password or 4–8 digit passcode"
                  : "passcode not set"
              : "required"
          }
          error={errors.secret}
        >
          <Input
            type="password"
            value={secret}
            onChange={(event) => setSecret(event.target.value)}
            autoComplete="current-password"
            autoFocus
          />
        </Field>

        <Field label="Reason" required={requireReason} error={errors.reason}>
          <Textarea
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder={requireReason ? "Why is this being done?" : "Optional note for the audit log"}
          />
        </Field>

        <p className="text-[11px] text-muted">
          Five wrong attempts lock this action for 15 minutes. Every attempt is recorded.
        </p>

        <ErrorBanner message={error} />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" onClick={() => void submit()} loading={busy}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
