import { useEffect, useRef, useState } from "react";
import { Download, FileSpreadsheet, FileText, HardDrive, Trash2, TriangleAlert } from "lucide-react";
import type { SheetData } from "write-excel-file/browser";
import { api } from "../api";
import { notifyError } from "./Toast";
import { Badge, Button, Card, Field, Input } from "./ui";
import { RETENTION_NOTICE } from "../../shared/retention";
import { saleTypeLabel } from "../../shared/saleType";

/* --------------------------------------------------------------- datasets */

type ColumnKind = "text" | "date" | "month" | "money" | "number" | "saleType";

type Column = { key: string; header: string; kind?: ColumnKind };

type DatasetKey =
  | "sales"
  | "purchases"
  | "stock"
  | "returns"
  | "schedule"
  | "suppliers"
  | "customers"
  | "audit";

type DatasetMeta = { label: string; sheet: string; columns: Column[] };

const MONEY = (key: string, header: string): Column => ({ key, header, kind: "money" });
const DATE = (key: string, header: string): Column => ({ key, header, kind: "date" });
const NUMBER = (key: string, header: string): Column => ({ key, header, kind: "number" });
const TEXT = (key: string, header: string): Column => ({ key, header });

const DATASETS: Record<DatasetKey, DatasetMeta> = {
  sales: {
    label: "Sales bills",
    sheet: "Sales",
    columns: [
      TEXT("bill_no", "Bill no."),
      DATE("created_at", "Date & time"),
      TEXT("customer", "Customer"),
      TEXT("patient_name", "Patient"),
      TEXT("doctor_name", "Doctor"),
      { key: "sale_type", header: "Sale type", kind: "saleType" },
      MONEY("delivery_charge_paise", "Delivery charge (₹)"),
      TEXT("delivery_address", "Delivery address"),
      MONEY("subtotal_paise", "Taxable value (₹)"),
      MONEY("tax_paise", "GST (₹)"),
      MONEY("discount_paise", "Discount (₹)"),
      MONEY("total_paise", "Total (₹)"),
      MONEY("paid_paise", "Paid (₹)"),
      TEXT("payment_status", "Payment"),
      TEXT("status", "Status"),
      TEXT("cashier", "Billed by"),
    ],
  },
  purchases: {
    label: "Purchases",
    sheet: "Purchases",
    columns: [
      TEXT("invoice_no", "Supplier invoice"),
      DATE("invoice_date", "Invoice date"),
      DATE("created_at", "Entered on"),
      TEXT("supplier", "Supplier"),
      NUMBER("items", "Lines"),
      MONEY("total_paise", "Total (₹)"),
      TEXT("status", "Status"),
      TEXT("entered_by", "Entered by"),
    ],
  },
  stock: {
    label: "Stock with batches",
    sheet: "Stock",
    columns: [
      TEXT("product", "Medicine"),
      TEXT("batch_no", "Batch"),
      { key: "expiry", header: "Expiry", kind: "month" },
      NUMBER("qty_on_hand_base", "On hand (base units)"),
      NUMBER("pack_size", "Pack size"),
      TEXT("unit_label", "Unit"),
      MONEY("mrp_paise_per_pack", "MRP / pack (₹)"),
      MONEY("purchase_rate_paise_per_pack", "Purchase rate / pack (₹)"),
      TEXT("supplier", "Supplier"),
    ],
  },
  returns: {
    label: "Returns",
    sheet: "Returns",
    columns: [
      TEXT("ref", "Return ref."),
      DATE("created_at", "Date"),
      TEXT("bill_no", "Original bill"),
      MONEY("total_paise", "Refund (₹)"),
      TEXT("reason", "Reason"),
      TEXT("recorded_by", "Recorded by"),
    ],
  },
  schedule: {
    label: "Schedule H/H1 register",
    sheet: "Schedule register",
    columns: [
      TEXT("register_no", "Register no."),
      DATE("created_at", "Date"),
      TEXT("schedule", "Schedule"),
      TEXT("product", "Medicine"),
      TEXT("bill_no", "Bill"),
      TEXT("patient_name", "Patient"),
      TEXT("prescriber_name", "Prescriber"),
      TEXT("prescriber_reg_no", "Prescriber reg. no."),
      NUMBER("qty_base", "Qty (base units)"),
    ],
  },
  suppliers: {
    label: "Suppliers",
    sheet: "Suppliers",
    columns: [
      TEXT("name", "Supplier"),
      TEXT("phone", "Phone"),
      TEXT("gstin", "GSTIN"),
      TEXT("address", "Address"),
      NUMBER("is_active", "Active"),
      DATE("created_at", "Added on"),
    ],
  },
  customers: {
    label: "Customers",
    sheet: "Customers",
    columns: [
      TEXT("name", "Customer"),
      TEXT("phone", "Phone"),
      TEXT("address", "Address"),
      MONEY("credit_limit_paise", "Credit limit (₹)"),
      DATE("created_at", "Added on"),
    ],
  },
  audit: {
    label: "Audit log",
    sheet: "Audit log",
    columns: [
      DATE("created_at", "Date & time"),
      TEXT("actor", "User"),
      TEXT("action", "Action"),
      TEXT("entity", "Entity"),
      TEXT("entity_id", "Entity id"),
      TEXT("detail", "Detail"),
    ],
  },
};

const ALL_DATASETS = Object.keys(DATASETS) as DatasetKey[];

/* ---------------------------------------------------------------- helpers */

const MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** dd-MMM-yyyy for a stored date or timestamp. */
function displayDate(value: unknown): string {
  const text = String(value ?? "");
  const match = /^(\d{4})-(\d{2})(?:-(\d{2}))?/.exec(text);
  if (!match) return text;
  const day = Number(match[3] ?? 1);
  return `${String(day).padStart(2, "0")}-${MONTHS[Number(match[2]) - 1]}-${match[1]}`;
}

/** MMM-yyyy for an expiry stored as a month. */
function displayMonth(value: unknown): string {
  const text = String(value ?? "");
  const match = /^(\d{4})-(\d{2})/.exec(text);
  if (!match) return text;
  return `${MONTHS[Number(match[2]) - 1]}-${match[1]}`;
}

function rupees(paise: unknown): number {
  const value = Number(paise);
  return Number.isFinite(value) ? Math.round(value) / 100 : 0;
}

type Row = Record<string, unknown>;

function cellText(row: Row, column: Column): string {
  const raw = row[column.key];
  if (raw === null || raw === undefined) return "";
  if (column.kind === "date") return displayDate(raw);
  if (column.kind === "month") return displayMonth(raw);
  if (column.kind === "saleType") return saleTypeLabel(String(raw));
  if (column.kind === "money") return rupees(raw).toFixed(2);
  return String(raw);
}

function csvEscape(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

function downloadBlob(content: string, filename: string, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

type ExportPage = { rows: Row[]; nextCursor: number | null };
type Summary = {
  counts: Record<DatasetKey, number>;
  earliestArchiveDate: string;
};
type Storage = {
  usedBytes: number;
  limitBytes: number;
  percent: number;
  warning: boolean;
  estimated: boolean;
};
type Preview = {
  allowed: boolean;
  reason: string | null;
  counts: { sales: number; purchases: number; schedule: number; audit: number; logins: number };
  cutoffs: { sales: string; schedule: string; audit: string };
  earliestArchiveDate: string;
};
type PurgeResult = {
  done: boolean;
  totals: { sales: number; purchases: number; schedule: number; audit: number; logins: number };
};

const PAGE_SIZE = 500;

/* -------------------------------------------------------------- component */

export function ExportArchive() {
  const today = isoDate(new Date());
  const [from, setFrom] = useState(() => isoDate(new Date(Date.now() - 30 * 86_400_000)));
  const [to, setTo] = useState(today);
  const [selected, setSelected] = useState<DatasetKey[]>(ALL_DATASETS);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [storage, setStorage] = useState<Storage | null>(null);
  const [busy, setBusy] = useState<"excel" | "pdf" | "csv" | "purge" | null>(null);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [ticket, setTicket] = useState<string | null>(null);

  const [before, setBefore] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const [password, setPassword] = useState("");

  const excelRef = useRef<typeof import("write-excel-file/browser") | null>(null);
  const pdfRef = useRef<{
    jsPDF: typeof import("jspdf").jsPDF;
    autoTable: (typeof import("jspdf-autotable"))["default"];
  } | null>(null);

  // Load the heavy spreadsheet/PDF libraries only when this screen is opened.
  useEffect(() => {
    let alive = true;
    void (async () => {
      const [excel, jspdf, autoTable] = await Promise.all([
        import("write-excel-file/browser"),
        import("jspdf"),
        import("jspdf-autotable"),
      ]);
      if (!alive) return;
      excelRef.current = excel;
      pdfRef.current = { jsPDF: jspdf.jsPDF, autoTable: autoTable.default };
    })().catch(() => {
      // The click handlers retry the import, so a transient failure is harmless.
    });
    return () => {
      alive = false;
    };
  }, []);

  async function ensureExcel() {
    if (!excelRef.current) excelRef.current = await import("write-excel-file/browser");
    return excelRef.current;
  }

  async function ensurePdf() {
    if (!pdfRef.current) {
      const [jspdf, autoTable] = await Promise.all([
        import("jspdf"),
        import("jspdf-autotable"),
      ]);
      pdfRef.current = { jsPDF: jspdf.jsPDF, autoTable: autoTable.default };
    }
    return pdfRef.current;
  }

  async function loadSummary() {
    try {
      const params = new URLSearchParams({ from, to });
      const result = await api.get<Summary>(`/export/summary?${params.toString()}`);
      setSummary(result);
      if (!before) setBefore(result.earliestArchiveDate);
    } catch (caught) {
      setMessage({ tone: "error", text: caught instanceof Error ? caught.message : "Could not read counts" });
    }
  }

  async function loadStorage() {
    try {
      setStorage(await api.get<Storage>("/storage"));
    } catch {
      // The meter is informational; failing it must not block exports.
    }
  }

  // Counts and the storage meter are re-read whenever the range changes.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await Promise.resolve();
      if (cancelled) return;
      try {
        const params = new URLSearchParams({ from, to });
        const result = await api.get<Summary>(`/export/summary?${params.toString()}`);
        if (cancelled) return;
        setSummary(result);
        setBefore((current) => current || result.earliestArchiveDate);
      } catch (caught) {
        if (!cancelled) {
          setMessage({
            tone: "error",
            text: caught instanceof Error ? caught.message : "Could not read counts",
          });
        }
        return;
      }
      try {
        const meter = await api.get<Storage>("/storage");
        if (!cancelled) setStorage(meter);
      } catch {
        // The meter is informational; failing it must not block exports.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [from, to]);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(before)) {
        if (!cancelled) setPreview(null);
        return;
      }
      setPreviewBusy(true);
      try {
        const result = await api.post<Preview>("/archive/preview", { before });
        if (!cancelled) setPreview(result);
      } catch (caught) {
        if (!cancelled) {
          setPreview(null);
          setMessage({
            tone: "error",
            text: caught instanceof Error ? caught.message : "Could not check the archive rules",
          });
        }
      } finally {
        if (!cancelled) setPreviewBusy(false);
      }
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [before]);

  function toggle(key: DatasetKey) {
    setTicket(null);
    setSelected((current) =>
      current.includes(key) ? current.filter((entry) => entry !== key) : [...current, key]
    );
  }

  async function fetchDataset(key: DatasetKey): Promise<Row[]> {
    const rows: Row[] = [];
    let after = 0;
    for (;;) {
      const params = new URLSearchParams({
        from,
        to,
        after: String(after),
        limit: String(PAGE_SIZE),
      });
      const page = await api.get<ExportPage>(`/export/${key}?${params.toString()}`);
      rows.push(...page.rows);
      setProgress((current) => ({ ...current, done: current.done + page.rows.length }));
      if (page.nextCursor === null) break;
      after = page.nextCursor;
    }
    return rows;
  }

  async function collect(): Promise<Array<[DatasetKey, Row[]]>> {
    const total = selected.reduce((sum, key) => sum + (summary?.counts[key] ?? 0), 0);
    setProgress({ done: 0, total });
    const result: Array<[DatasetKey, Row[]]> = [];
    for (const key of selected) {
      result.push([key, await fetchDataset(key)]);
    }
    return result;
  }

  async function issueTicket() {
    const result = await api.post<{ ticket: string }>("/export/ticket", {
      from,
      to,
      datasets: selected,
    });
    setTicket(result.ticket);
  }

  function fail(caught: unknown) {
    const text = caught instanceof Error ? caught.message : "The export failed";
    setMessage({ tone: "error", text });
    notifyError(text);
  }

  function fileName(extension: string): string {
    return `medistore-${from}-to-${to}.${extension}`;
  }

  async function downloadExcel() {
    if (selected.length === 0) return;
    setBusy("excel");
    setMessage(null);
    try {
      const data = await collect();
      const excel = await ensureExcel();
      const sheets = data.map(([key, rows]) => {
        const meta = DATASETS[key];
        const sheetData: SheetData = [
          meta.columns.map((column) => ({
            value: column.header,
            fontWeight: "bold" as const,
            backgroundColor: "#EEF2F7",
          })),
          ...rows.map((row) =>
            meta.columns.map((column) => {
              if (column.kind === "money") {
                return { value: rupees(row[column.key]), type: Number, format: "#,##0.00" };
              }
              if (column.kind === "number") {
                return { value: Number(row[column.key] ?? 0), type: Number };
              }
              return { value: cellText(row, column), type: String };
            })
          ),
        ];
        return {
          sheet: meta.sheet,
          data: sheetData,
          columns: meta.columns.map((column) => ({
            width: Math.min(40, Math.max(14, column.header.length + 6)),
          })),
          stickyRowsCount: 1,
        };
      });
      const file = excel.default(sheets);
      await (file as { toFile: (name: string) => Promise<void> }).toFile(fileName("xlsx"));
      await issueTicket();
      setMessage({ tone: "ok", text: "Excel file downloaded. You can now remove old records below." });
    } catch (caught) {
      fail(caught);
    } finally {
      setBusy(null);
      setProgress({ done: 0, total: 0 });
    }
  }

  async function downloadCsv() {
    if (selected.length === 0) return;
    setBusy("csv");
    setMessage(null);
    try {
      const data = await collect();
      const lines: string[] = [];
      for (const [key, rows] of data) {
        const meta = DATASETS[key];
        lines.push(meta.label);
        lines.push(meta.columns.map((column) => csvEscape(column.header)).join(","));
        for (const row of rows) {
          lines.push(meta.columns.map((column) => csvEscape(cellText(row, column))).join(","));
        }
        lines.push("");
      }
      // The BOM keeps Excel from mangling the ₹ symbol in headers.
      downloadBlob(`\uFEFF${lines.join("\r\n")}`, fileName("csv"), "text/csv;charset=utf-8");
      await issueTicket();
      setMessage({ tone: "ok", text: "CSV file downloaded. You can now remove old records below." });
    } catch (caught) {
      fail(caught);
    } finally {
      setBusy(null);
      setProgress({ done: 0, total: 0 });
    }
  }

  async function downloadPdf() {
    if (selected.length === 0) return;
    setBusy("pdf");
    setMessage(null);
    try {
      const data = await collect();
      const { jsPDF, autoTable } = await ensurePdf();
      const doc = new jsPDF({ unit: "pt", format: "a4" });
      doc.setFontSize(15);
      doc.text("MediStore — records summary", 40, 48);
      doc.setFontSize(9);
      doc.setTextColor(90);
      doc.text(`Period: ${displayDate(from)} to ${displayDate(to)}`, 40, 66);
      doc.text(`Generated: ${new Date().toLocaleString("en-IN")}`, 40, 80);

      const body = data.map(([key, rows]) => {
        const meta = DATASETS[key];
        const moneyColumn = meta.columns.find((column) => column.kind === "money");
        const money = moneyColumn
          ? rows.reduce((sum, row) => sum + rupees(row[moneyColumn.key]), 0)
          : null;
        return [
          meta.label,
          String(rows.length),
          money === null ? "—" : `Rs ${money.toFixed(2)}`,
        ];
      });

      autoTable(doc, {
        startY: 96,
        head: [["Data type", "Rows", "Money total"]],
        body,
        styles: { fontSize: 9, cellPadding: 5 },
        headStyles: { fillColor: [31, 78, 121] },
        theme: "grid",
      });

      doc.setFontSize(8);
      const lastY =
        (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 140;
      doc.setTextColor(110);
      doc.text(
        "Full detail is in the Excel and CSV files. Nothing has been deleted by exporting.",
        40,
        lastY + 24
      );
      doc.text(RETENTION_NOTICE, 40, lastY + 36);
      doc.save(fileName("pdf"));
      await issueTicket();
      setMessage({ tone: "ok", text: "PDF summary downloaded. You can now remove old records below." });
    } catch (caught) {
      fail(caught);
    } finally {
      setBusy(null);
      setProgress({ done: 0, total: 0 });
    }
  }

  async function runPurge() {
    if (!ticket || !preview?.allowed) return;
    setBusy("purge");
    setMessage(null);
    try {
      let done = false;
      let totals: PurgeResult["totals"] | null = null;
      let guard = 0;
      while (!done && guard < 100) {
        const result = await api.post<PurgeResult>("/archive/purge", {
          before,
          ticket,
          confirmation,
          secret: password,
        });
        done = result.done;
        totals = result.totals;
        guard += 1;
        if (!done) setProgress((current) => ({ ...current, done: current.done + 1 }));
      }
      setConfirmation("");
      setPassword("");
      setTicket(null);
      setMessage({
        tone: "ok",
        text: `Removed ${totals?.sales ?? 0} bills, ${totals?.purchases ?? 0} purchases, ${
          totals?.audit ?? 0
        } audit rows and ${totals?.logins ?? 0} login rows. An audit entry was written.`,
      });
      void loadStorage();
      void loadSummary();
      const refreshed = await api.post<Preview>("/archive/preview", { before });
      setPreview(refreshed);
    } catch (caught) {
      fail(caught);
    } finally {
      setBusy(null);
      setProgress({ done: 0, total: 0 });
    }
  }

  const percent = progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;
  const canPurge =
    Boolean(ticket) &&
    Boolean(preview?.allowed) &&
    confirmation.trim().toUpperCase() === "DELETE" &&
    password.length > 0 &&
    busy === null;

  return (
    <Card className="mt-4 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">Data export and archive</h2>
          <p className="mt-0.5 text-xs text-muted">
            Files are built in this browser in pages of {PAGE_SIZE} rows, so a large export
            never overloads the server.
          </p>
        </div>
        <Badge tone="accent">
          <HardDrive className="h-3 w-3" /> {storage ? `${storage.percent}% of 5 GB` : "storage"}
        </Badge>
      </div>

      {storage ? (
        <div className="mt-3">
          <div className="h-2 w-full overflow-hidden rounded-full bg-paper">
            <div
              className={`h-2 rounded-full ${storage.warning ? "bg-danger" : "bg-accent"}`}
              style={{ width: `${Math.max(2, Math.min(100, storage.percent))}%` }}
            />
          </div>
          <p className="mt-1 text-[11px] text-muted">
            {storage.warning ? (
              <span className="font-medium text-danger">
                Database is {storage.percent}% full. Export and remove old records soon.{" "}
              </span>
            ) : null}
            {(storage.usedBytes / (1024 * 1024)).toFixed(1)} MB used of 5 GB
            {storage.estimated ? " (estimated)" : ""}.
          </p>
        </div>
      ) : null}

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <Field label="From">
          <Input type="date" value={from} max={to} onChange={(event) => setFrom(event.target.value)} />
        </Field>
        <Field label="To">
          <Input type="date" value={to} min={from} onChange={(event) => setTo(event.target.value)} />
        </Field>
      </div>

      <div className="mt-3">
        <p className="text-xs font-medium text-muted">Data types</p>
        <div className="mt-1.5 grid gap-1.5 sm:grid-cols-2 lg:grid-cols-4">
          {ALL_DATASETS.map((key) => (
            <label
              key={key}
              className="flex items-center gap-2 rounded-lg border border-line px-2 py-1.5 text-xs"
            >
              <input
                type="checkbox"
                checked={selected.includes(key)}
                onChange={() => toggle(key)}
                className="accent-accent"
              />
              <span className="flex-1">{DATASETS[key].label}</span>
              <span className="text-[10px] text-muted">{summary?.counts[key] ?? "—"}</span>
            </label>
          ))}
        </div>
        <p className="mt-1 text-[11px] text-muted">
          Stock, suppliers and customers are exported as they stand today; the date range
          applies to bills, purchases, returns, the register and the audit log.
        </p>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <Button onClick={() => void downloadExcel()} loading={busy === "excel"} disabled={busy !== null}>
          <FileSpreadsheet className="h-4 w-4" /> Download Excel
        </Button>
        <Button
          variant="secondary"
          onClick={() => void downloadPdf()}
          loading={busy === "pdf"}
          disabled={busy !== null}
        >
          <FileText className="h-4 w-4" /> PDF summary
        </Button>
        <Button
          variant="secondary"
          onClick={() => void downloadCsv()}
          loading={busy === "csv"}
          disabled={busy !== null}
        >
          <Download className="h-4 w-4" /> Plain CSV
        </Button>
      </div>

      {busy === "purge" ? (
        <p className="mt-3 text-xs text-muted">
          Removing old records in small batches…
        </p>
      ) : progress.total > 0 ? (
        <div className="mt-3">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-paper">
            <div
              className="h-1.5 rounded-full bg-accent transition-all"
              style={{ width: `${percent}%` }}
            />
          </div>
          <p className="mt-1 text-[11px] text-muted">
            {progress.done} of {progress.total} rows · {percent}%
          </p>
        </div>
      ) : null}

      {message ? (
        <p
          className={`mt-3 rounded-xl border px-3 py-2 text-sm ${
            message.tone === "ok"
              ? "border-ok/20 bg-ok-soft text-ok"
              : "border-danger/20 bg-danger-soft text-danger"
          }`}
        >
          {message.text}
        </p>
      ) : null}

      <div className="mt-5 border-t border-line pt-4">
        <h3 className="text-sm font-semibold">Remove old records</h3>
        <p className="mt-0.5 text-xs text-muted">
          Only completed bills, purchases, returns, register rows and audit/login logs older
          than the date below are removed. Products, batches (including stock), suppliers,
          customers and the stock ledger are never deleted.
        </p>

        {!ticket ? (
          <p className="mt-2 rounded-xl border border-warn/30 bg-warn-soft px-3 py-2 text-xs text-warn">
            Download a fresh export first. Removal stays locked until an export from this
            session succeeds.
          </p>
        ) : (
          <p className="mt-2 text-[11px] text-ok">
            Fresh export recorded for {displayDate(from)} to {displayDate(to)}.
          </p>
        )}

        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field
            label="Remove records older than"
            hint={preview ? `earliest allowed ${displayDate(preview.earliestArchiveDate)}` : undefined}
          >
            <Input
              type="date"
              value={before}
              max={preview?.earliestArchiveDate ?? summary?.earliestArchiveDate ?? today}
              onChange={(event) => setBefore(event.target.value)}
            />
          </Field>
          <div className="rounded-xl border border-line bg-paper p-3 text-xs">
            {previewBusy ? (
              <p className="text-muted">Checking…</p>
            ) : preview ? (
              preview.allowed ? (
                <ul className="space-y-0.5 text-muted">
                  <li>{preview.counts.sales} bills</li>
                  <li>{preview.counts.purchases} purchases</li>
                  <li>{preview.counts.schedule} Schedule register rows</li>
                  <li>{preview.counts.audit} audit rows</li>
                  <li>{preview.counts.logins} login rows</li>
                </ul>
              ) : (
                <p className="flex items-start gap-1.5 font-medium text-danger">
                  <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  {preview.reason}
                </p>
              )
            ) : (
              <p className="text-muted">Choose a date to check what would be removed.</p>
            )}
          </div>
        </div>

        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field label="Type DELETE to confirm" required>
            <Input
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
              placeholder="DELETE"
              autoComplete="off"
            />
          </Field>
          <Field label="Admin password" required hint="re-enter to authorise">
            <Input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
            />
          </Field>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <p className="max-w-md text-[11px] text-muted">{RETENTION_NOTICE}</p>
          <Button
            variant="danger"
            onClick={() => void runPurge()}
            loading={busy === "purge"}
            disabled={!canPurge}
          >
            <Trash2 className="h-4 w-4" /> Remove old records
          </Button>
        </div>
      </div>
    </Card>
  );
}
