import type { Context } from "hono";
import {
  audit,
  confirmationFailure,
  confirmationStatus,
  confirmationSuccess,
  CONFIRM_LOCK_MINUTES,
  verifyPassword,
} from "../auth";
import type { AppEnv } from "../env";
import { actor, bad, optionalString } from "./helpers";

export type ConfirmationMethod = "password" | "passcode";

export type ActionConfirmation = {
  method: ConfirmationMethod;
  reason: string | null;
};

const LOCKED_MESSAGE = `Too many wrong attempts. Try again in ${CONFIRM_LOCK_MINUTES} minutes.`;

/** Password-only actions never even look at the manager passcode. */
export function passcodeAllowed(allowPasscode: boolean, secret: string): boolean {
  return allowPasscode && /^\d{4,8}$/.test(secret);
}

/**
 * Sensitive actions accept either an active admin's password or the manager
 * passcode. Every attempt is audit logged and five wrong secrets lock the user
 * out for fifteen minutes through the existing AuthGuardDO.
 */
export async function verifyActionConfirmation(
  c: Context<AppEnv>,
  raw: Record<string, unknown>,
  options: {
    action: string;
    allowPasscode: boolean;
    requireReason?: boolean;
    entity?: string;
    entityId?: string | number;
  }
): Promise<ActionConfirmation> {
  const user = actor(c);
  const reason = optionalString(raw.reason, "Reason", 300);
  if (options.requireReason && !reason) {
    bad("Enter a reason for this action.");
  }

  const secretRaw = raw.secret ?? raw.password;
  const secret = typeof secretRaw === "string" ? secretRaw.trim() : "";
  if (!secret) {
    bad(
      options.allowPasscode
        ? "Enter the admin password or manager passcode."
        : "Enter the admin password."
    );
  }

  const status = await confirmationStatus(c.env, user.id);
  if (status.locked) {
    await audit(
      c,
      "confirm.denied",
      options.entity ?? "confirm",
      options.entityId,
      JSON.stringify({
        action: options.action,
        attempted: options.allowPasscode ? "password-or-passcode" : "password",
        reason,
        result: "locked",
      })
    );
    bad(LOCKED_MESSAGE, 429);
  }

  let method: ConfirmationMethod | null = null;
  if (passcodeAllowed(options.allowPasscode, secret)) {
    const stored = await c.env.DB.prepare(
      "SELECT value FROM settings WHERE key = 'manager_passcode_hash'"
    ).first<{ value: string }>();
    if (stored && (await verifyPassword(secret, stored.value))) {
      method = "passcode";
    }
  }

  if (!method) {
    // Any active admin's password works, so a pharmacist with the manager
    // passcode and an admin are both able to authorise a counter action.
    const admins = await c.env.DB.prepare(
      "SELECT password_hash FROM users WHERE role = 'admin' AND is_active = 1 LIMIT 5"
    ).all<{ password_hash: string }>();
    for (const admin of admins.results) {
      if (await verifyPassword(secret, admin.password_hash)) {
        method = "password";
        break;
      }
    }
  }

  if (!method) {
    await confirmationFailure(c.env, user.id);
    const after = await confirmationStatus(c.env, user.id);
    await audit(
      c,
      "confirm.denied",
      options.entity ?? "confirm",
      options.entityId,
      JSON.stringify({
        action: options.action,
        attempted: options.allowPasscode ? "password-or-passcode" : "password",
        reason,
        result: "denied",
      })
    );
    if (after.locked) bad(LOCKED_MESSAGE, 429);
    bad(
      options.allowPasscode
        ? "That password or passcode is wrong."
        : "The admin password is wrong.",
      403
    );
  }

  await confirmationSuccess(c.env, user.id);
  return { method, reason };
}

/** Small helper so success audit entries always carry the method used. */
export function confirmationAudit(
  confirmation: ActionConfirmation,
  extra: Record<string, unknown> = {}
): string {
  return JSON.stringify({
    method: confirmation.method,
    reason: confirmation.reason,
    result: "ok",
    ...extra,
  });
}
