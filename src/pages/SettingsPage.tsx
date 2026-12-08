import { useState } from "react";
import { Plus, RefreshCw, ShieldCheck, TriangleAlert } from "lucide-react";
import { api } from "../api";
import { useFetch } from "../hooks";
import { paiseFromRupees } from "../../shared/money";
import { numberFromInput } from "../lib/format";
import { notifyError } from "../components/Toast";
import { ExportArchive } from "../components/ExportArchive";
import { ConfirmDialog, type ConfirmationInput } from "../components/ConfirmDialog";
import { useFieldErrors } from "../lib/formErrors";
import type { Role, ShopSettings, User } from "../types";
import {
  Badge,
  Button,
  Card,
  ErrorBanner,
  Field,
  Input,
  Modal,
  PageHeader,
  Select,
  Spinner,
  TableWrap,
  Td,
  Textarea,
  Th,
} from "../components/ui";

type Reconciliation = {
  ok: boolean;
  mismatches: Array<{
    batch_id: number;
    batch_no: string;
    name: string;
    expiry: string;
    qty_on_hand_base: number;
    ledger_qty_base: number;
  }>;
  batches: number;
  qtyBase: number;
};

export function SettingsPage({
  onShopUpdate,
}: {
  onShopUpdate: (shop: ShopSettings) => void;
}) {
  const shop = useFetch<{ settings: ShopSettings }>("/settings");
  const users = useFetch<{ users: User[] }>("/users");
  const recon = useFetch<Reconciliation>("/reports/reconciliation");

  const [error, setError] = useState<string | null>(null);
  const [userModal, setUserModal] = useState(false);
  const [userChange, setUserChange] = useState<{
    id: number;
    patch: Record<string, unknown>;
  } | null>(null);

  function updateUser(id: number, patch: Record<string, unknown>) {
    setError(null);
    setUserChange({ id, patch });
  }

  async function applyUserChange({ secret, reason }: ConfirmationInput) {
    if (!userChange) return;
    await api.patch(`/users/${userChange.id}`, {
      ...userChange.patch,
      secret,
      reason,
    });
    setUserChange(null);
    users.reload();
  }

  return (
    <div>
      <PageHeader
        title="Settings"
        subtitle="Shop identity, staff accounts and the stock-ledger check."
        actions={
          <Button variant="secondary" size="sm" onClick={() => { shop.reload(); users.reload(); recon.reload(); }}>
            <RefreshCw className="h-4 w-4" /> Refresh
          </Button>
        }
      />

      <ErrorBanner message={error ?? shop.error ?? users.error ?? recon.error} />

      <div className="grid gap-4 lg:grid-cols-[1.1fr_1fr]">
        <Card className="p-4">
          <h2 className="text-sm font-semibold">Shop details</h2>
          <p className="mt-0.5 text-xs text-muted">
            These print on 80 mm receipts and A4 invoices.
          </p>
          {shop.loading && !shop.data ? (
            <Spinner label="Loading settings" />
          ) : shop.data ? (
            <ShopForm initial={shop.data.settings} onSaved={onShopUpdate} />
          ) : null}
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Staff accounts</h2>
            <Button size="sm" onClick={() => setUserModal(true)}>
              <Plus className="h-4 w-4" /> Add user
            </Button>
          </div>
          <p className="mt-0.5 text-xs text-muted">
            Admins manage users; pharmacists buy, sell and return; cashiers bill only.
          </p>
          {users.loading && !users.data ? (
            <Spinner label="Loading staff" />
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[420px] text-left text-sm">
                <thead>
                  <tr className="text-[11px] uppercase tracking-wide text-muted">
                    <th className="py-1.5 font-semibold">Name</th>
                    <th className="py-1.5 font-semibold">Role</th>
                    <th className="py-1.5 font-semibold">Active</th>
                  </tr>
                </thead>
                <tbody>
                  {users.data?.users.map((user) => (
                    <tr key={user.id} className="border-t border-line/70">
                      <td className="py-2">
                        <p className="font-medium">{user.name}</p>
                        <p className="text-[11px] text-muted">{user.email}</p>
                      </td>
                      <td className="py-2">
                        <Select
                          value={user.role}
                          onChange={(event) =>
                            void updateUser(user.id, { role: event.target.value as Role })
                          }
                          className="h-8 text-xs"
                        >
                          <option value="admin">Admin</option>
                          <option value="pharmacist">Pharmacist</option>
                          <option value="cashier">Cashier</option>
                        </Select>
                      </td>
                      <td className="py-2">
                        <div className="flex items-center gap-1.5">
                          <Badge tone={user.is_active === 0 ? "neutral" : "ok"}>
                            {user.is_active === 0 ? "inactive" : "active"}
                          </Badge>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() =>
                              void updateUser(user.id, {
                                isActive: user.is_active === 0,
                              })
                            }
                          >
                            {user.is_active === 0 ? "Activate" : "Deactivate"}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      <div className="mt-4">
        <PasscodeCard />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Ledger reconciliation</h2>
            {recon.data ? (
              <Badge tone={recon.data.ok ? "ok" : "danger"}>
                {recon.data.ok ? "balanced" : `${recon.data.mismatches.length} mismatch(es)`}
              </Badge>
            ) : null}
          </div>
          <p className="mt-0.5 text-xs text-muted">
            Compares every batch quantity with the sum of its stock movements.
          </p>
          {recon.loading && !recon.data ? (
            <Spinner label="Checking ledger" />
          ) : recon.data?.ok ? (
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-ok/20 bg-ok-soft p-3 text-sm text-ok">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
              <p>
                Balanced across {recon.data.batches} batches and {recon.data.qtyBase} base units.
              </p>
            </div>
          ) : (
            <div className="mt-3 space-y-2">
              <div className="flex items-start gap-2 rounded-xl border border-danger/20 bg-danger-soft p-3 text-sm text-danger">
                <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
                <p>Some batches disagree with the ledger. Investigate before trusting stock.</p>
              </div>
              <TableWrap>
                <thead>
                  <tr>
                    <Th>Medicine</Th>
                    <Th>Batch</Th>
                    <Th className="text-right">Batch qty</Th>
                    <Th className="text-right">Ledger</Th>
                  </tr>
                </thead>
                <tbody>
                  {recon.data?.mismatches.map((row) => (
                    <tr key={row.batch_id}>
                      <Td>{row.name}</Td>
                      <Td className="text-muted">{row.batch_no}</Td>
                      <Td className="num text-right">{row.qty_on_hand_base}</Td>
                      <Td className="num text-right">{row.ledger_qty_base}</Td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            </div>
          )}
        </Card>

        <Card className="p-4">
          <h2 className="text-sm font-semibold">Operational notes</h2>
          <ul className="mt-2 space-y-2 text-xs text-muted">
            <li>
              <span className="font-medium text-ink">FEFO</span> is enforced at checkout, not just
              displayed. Expired batches are excluded by the server and by a database trigger.
            </li>
            <li>
              <span className="font-medium text-ink">Atomic bills.</span> If any update fails, the
              whole bill rolls back; nothing is part-charged.
            </li>
            <li>
              <span className="font-medium text-ink">Retries.</span> Sale and purchase requests
              carry an idempotency key, so a network retry cannot double-charge or double-receive.
            </li>
          </ul>
        </Card>
      </div>

      <ExportArchive />

      <AddUserModal
        open={userModal}
        onClose={() => setUserModal(false)}
        onSaved={() => {
          setUserModal(false);
          users.reload();
        }}
      />

      <ConfirmDialog
        key={userChange ? `user-${userChange.id}-${Object.keys(userChange.patch).join("-")}` : "closed"}
        open={userChange !== null}
        title="Confirm staff account change"
        description="Creating, changing or removing staff accounts needs the admin password."
        confirmLabel="Apply change"
        requireReason={false}
        allowPasscode={false}
        onClose={() => setUserChange(null)}
        onConfirm={applyUserChange}
      />
    </div>
  );
}

function ShopForm({
  initial,
  onSaved,
}: {
  initial: ShopSettings;
  onSaved: (settings: ShopSettings) => void;
}) {
  const [form, setForm] = useState<ShopSettings>(initial);
  const [maxRoundOff, setMaxRoundOff] = useState(() => {
    const paise = Number(initial.max_roundoff_paise);
    return ((Number.isFinite(paise) && paise >= 0 ? paise : 1_000) / 100)
      .toFixed(2)
      .replace(/\.00$/, "");
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const { errors, show } = useFieldErrors();

  function setField(key: string, value: string) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function save() {
    const found: Record<string, string> = {};
    if (!(form.shop_name ?? "").trim()) found.shopName = "Enter the shop name.";
    const roundOffRupees = numberFromInput(maxRoundOff, 10);
    if (roundOffRupees < 0 || roundOffRupees > 500) {
      found.maxRoundOff = "Choose a round-off limit between ₹0 and ₹500.";
    }
    if (!show(found)) return;
    setConfirmOpen(true);
  }

  async function performSave({ secret, reason }: ConfirmationInput) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const body = {
        ...form,
        max_roundoff_paise: String(paiseFromRupees(numberFromInput(maxRoundOff, 10))),
        secret,
        reason,
      };
      const result = await api.put<{ settings: ShopSettings }>("/settings", body);
      setForm(result.settings);
      onSaved(result.settings);
      setNotice("Shop details saved. Receipts use these details.");
      setConfirmOpen(false);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Could not save settings";
      setError(message);
      throw caught;
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 space-y-3">
      <Field label="Shop name" required error={errors.shopName}>
        <Input
          value={form.shop_name ?? ""}
          onChange={(event) => setField("shop_name", event.target.value)}
        />
      </Field>
      <Field label="Address">
        <Textarea
          value={form.shop_address ?? ""}
          onChange={(event) => setField("shop_address", event.target.value)}
        />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Phone">
          <Input
            value={form.shop_phone ?? ""}
            onChange={(event) => setField("shop_phone", event.target.value)}
          />
        </Field>
        <Field label="GSTIN">
          <Input
            value={form.shop_gstin ?? ""}
            onChange={(event) => setField("shop_gstin", event.target.value)}
          />
        </Field>
      </div>
      <Field label="Drug licence">
        <Input
          value={form.shop_drug_license ?? ""}
          onChange={(event) => setField("shop_drug_license", event.target.value)}
        />
      </Field>
      <Field label="Receipt footer">
        <Input
          value={form.receipt_footer ?? ""}
          onChange={(event) => setField("receipt_footer", event.target.value)}
        />
      </Field>
      <Field
        label="Max round-off (₹)"
        hint="small shortfalls the counter may write off"
        error={errors.maxRoundOff}
      >
        <Input
          inputMode="decimal"
          value={maxRoundOff}
          onChange={(event) => setMaxRoundOff(event.target.value)}
        />
      </Field>
      <ErrorBanner message={error} />
      {notice ? (
        <div className="rounded-xl border border-ok/20 bg-ok-soft px-3 py-2 text-sm text-ok">
          {notice}
        </div>
      ) : null}
      <div className="flex justify-end">
        <Button onClick={() => void save()} loading={busy}>
          Save shop details
        </Button>
      </div>

      <ConfirmDialog
        key={confirmOpen ? "shop-open" : "shop-closed"}
        open={confirmOpen}
        title="Confirm settings change"
        description="Shop details change every receipt. Enter the admin password to save them."
        confirmLabel="Save settings"
        requireReason={false}
        allowPasscode={false}
        onClose={() => setConfirmOpen(false)}
        onConfirm={performSave}
      />
    </div>
  );
}

function AddUserModal({
  open,
  onClose,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<Role>("cashier");
  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const { errors, show } = useFieldErrors();

  function save() {
    const found: Record<string, string> = {};
    if (!name.trim()) found.name = "Enter the staff member's name.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))
      found.email = "Enter a valid email address.";
    if (password.length < 8) found.password = "Use at least 8 characters.";
    if (!show(found)) return;
    setConfirmOpen(true);
  }

  async function createUser({ secret, reason }: ConfirmationInput) {
    setBusy(true);
    try {
      await api.post("/users", { name, email, password, role, secret, reason });
      setName("");
      setEmail("");
      setPassword("");
      setRole("cashier");
      setConfirmOpen(false);
      onSaved();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
    <Modal open={open} onClose={onClose} title="Add staff user">
      <div className="space-y-3">
        <Field label="Name" required error={errors.name}>
          <Input value={name} onChange={(event) => setName(event.target.value)} />
        </Field>
        <Field label="Email" required error={errors.email}>
          <Input type="email" value={email} onChange={(event) => setEmail(event.target.value)} />
        </Field>
        <Field
          label="Temporary password"
          required
          hint="at least 8 characters"
          error={errors.password}
        >
          <Input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </Field>
        <Field label="Role">
          <Select value={role} onChange={(event) => setRole(event.target.value as Role)}>
            <option value="cashier">Cashier</option>
            <option value="pharmacist">Pharmacist</option>
            <option value="admin">Admin</option>
          </Select>
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button
            onClick={save}
            loading={busy}
            disabled={!name.trim() || !email.trim() || password.length < 8}
          >
            Create user
          </Button>
        </div>
      </div>
    </Modal>

    <ConfirmDialog
      key={confirmOpen ? "new-user-open" : "new-user-closed"}
      open={confirmOpen}
      title="Confirm new staff account"
      description="Creating a user needs the admin password."
      confirmLabel="Create user"
      requireReason={false}
      allowPasscode={false}
      onClose={() => setConfirmOpen(false)}
      onConfirm={createUser}
    />
    </>
  );
}

function PasscodeCard() {
  const status = useFetch<{ passcodeSet: boolean }>("/confirm/status");
  const [passcode, setPasscode] = useState("");
  const [pending, setPending] = useState<"enable" | "disable" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const { errors, show } = useFieldErrors();

  function requestEnable() {
    if (!show(/^\d{4,8}$/.test(passcode) ? {} : { passcode: "Use 4 to 8 digits." })) return;
    setNotice(null);
    setPending("enable");
  }

  async function applyPasscode({ secret, reason }: ConfirmationInput) {
    try {
      await api.put("/settings/passcode", {
        enabled: pending === "enable",
        passcode: pending === "enable" ? passcode : undefined,
        secret,
        reason,
      });
      setNotice(
        pending === "enable"
          ? "Manager passcode saved. It can now authorise counter actions."
          : "Manager passcode turned off. Counter actions need the admin password."
      );
      setPending(null);
      setPasscode("");
      status.reload();
    } catch (caught) {
      notifyError(caught instanceof Error ? caught.message : "Could not update the passcode");
      throw caught;
    }
  }

  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">Manager passcode</h2>
          <p className="mt-0.5 text-xs text-muted">
            A 4 to 8 digit passcode lets a pharmacist authorise counter actions without the
            admin password. It is stored hashed, never as plain text.
          </p>
        </div>
        <Badge tone={status.data?.passcodeSet ? "ok" : "neutral"}>
          {status.data?.passcodeSet ? "set" : "not set"}
        </Badge>
      </div>

      <div className="mt-3 flex flex-wrap items-end gap-2">
        <div className="w-40">
          <Field label="New passcode" error={errors.passcode}>
            <Input
              type="password"
              inputMode="numeric"
              maxLength={8}
              value={passcode}
              onChange={(event) => setPasscode(event.target.value.replace(/\D/g, ""))}
              placeholder="4–8 digits"
              autoComplete="new-password"
            />
          </Field>
        </div>
        <Button onClick={requestEnable} disabled={passcode.length < 4}>
          {status.data?.passcodeSet ? "Change passcode" : "Set passcode"}
        </Button>
        {status.data?.passcodeSet ? (
          <Button
            variant="secondary"
            onClick={() => {
              setNotice(null);
              setPending("disable");
            }}
          >
            Turn off
          </Button>
        ) : null}
      </div>

      {notice ? (
        <p className="mt-3 rounded-xl border border-ok/20 bg-ok-soft px-3 py-2 text-xs text-ok">
          {notice}
        </p>
      ) : null}

      <ConfirmDialog
        key={pending ?? "closed"}
        open={pending !== null}
        title={pending === "disable" ? "Turn off the manager passcode?" : "Confirm passcode change"}
        description="The admin password is required to change or remove the manager passcode."
        confirmLabel={pending === "disable" ? "Turn off" : "Save passcode"}
        requireReason={false}
        allowPasscode={false}
        onClose={() => setPending(null)}
        onConfirm={applyPasscode}
      />
    </Card>
  );
}
