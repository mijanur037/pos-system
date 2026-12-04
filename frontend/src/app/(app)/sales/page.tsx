"use client";

import { useEffect, useState } from "react";
import { isManager, useUser } from "@/components/AppShell";
import Receipt from "@/components/Receipt";
import { Badge, Empty, ErrorText, Field, Modal, PageHeader } from "@/components/ui";
import { api, download, errMsg, fmtDateTime, isoDate, money, type Sale } from "@/lib/api";

export default function SalesPage() {
  const user = useUser();
  const manager = isManager(user);
  const [sales, setSales] = useState<Sale[]>([]);
  const [start, setStart] = useState(isoDate());
  const [end, setEnd] = useState(isoDate());
  const [status, setStatus] = useState("");
  const [method, setMethod] = useState("");
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<Sale | null>(null);
  const [refunding, setRefunding] = useState<Sale | null>(null);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const params = () => {
    const p = new URLSearchParams();
    if (!q) {
      p.set("start", start);
      p.set("end", end);
    }
    if (status) p.set("status", status);
    if (method) p.set("payment_method", method);
    return p;
  };

  useEffect(() => {
    const p = params();
    if (q) p.set("q", q);
    p.set("limit", "1000");
    const t = setTimeout(() => api<Sale[]>(`/api/sales?${p}`).then(setSales).catch((e) => setError(errMsg(e))), 150);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start, end, status, method, q, reloadKey]);

  const completed = sales.filter((s) => s.status === "completed");
  const revenue = completed.reduce((t, s) => t + Number(s.total), 0);

  return (
    <div>
      <PageHeader title="Sales">
        {manager && <button className="btn-secondary" onClick={() => download(`/api/sales/export.csv?${params()}`)}>Export CSV</button>}
      </PageHeader>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        <input className="input w-52" placeholder="Find invoice no…" value={q} onChange={(e) => setQ(e.target.value)} />
        <input type="date" className="input w-40" value={start} onChange={(e) => setStart(e.target.value)} disabled={!!q} />
        <span>to</span>
        <input type="date" className="input w-40" value={end} onChange={(e) => setEnd(e.target.value)} disabled={!!q} />
        <select className="input w-36" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Any status</option>
          <option value="completed">Completed</option>
          <option value="refunded">Refunded</option>
        </select>
        <select className="input w-36" value={method} onChange={(e) => setMethod(e.target.value)}>
          <option value="">Any payment</option>
          <option value="cash">Cash</option>
          <option value="card">Card</option>
          <option value="mobile">Mobile</option>
        </select>
        <span className="ml-auto text-slate-600">
          {completed.length} completed · <strong>{money(revenue)}</strong>
        </span>
      </div>
      <ErrorText error={error} />

      <div className="card overflow-x-auto p-0">
        <table className="w-full">
          <thead className="bg-slate-50">
            <tr>
              <th className="th">Invoice</th>
              <th className="th">Time</th>
              <th className="th">Cashier</th>
              <th className="th">Customer</th>
              <th className="th text-right">Items</th>
              <th className="th">Payment</th>
              <th className="th text-right">Total</th>
              <th className="th">Status</th>
              <th className="th" />
            </tr>
          </thead>
          <tbody>
            {sales.map((s) => (
              <tr key={s.id} className="border-t border-slate-100 hover:bg-slate-50">
                <td className="td font-mono text-xs">{s.invoice_no}</td>
                <td className="td whitespace-nowrap">{fmtDateTime(s.created_at)}</td>
                <td className="td">{s.cashier.full_name}</td>
                <td className="td text-slate-600">{s.customer?.name ?? "—"}</td>
                <td className="td text-right tabular-nums">{s.items.reduce((n, i) => n + i.quantity, 0)}</td>
                <td className="td capitalize">{s.payment_method}</td>
                <td className="td text-right font-medium tabular-nums">{money(s.total)}</td>
                <td className="td">
                  <Badge tone={s.status === "completed" ? "green" : "red"}>{s.status}</Badge>
                </td>
                <td className="td whitespace-nowrap text-right">
                  <button className="text-blue-600 hover:underline" onClick={() => setSelected(s)}>View</button>
                  {manager && s.status === "completed" && (
                    <button className="ml-3 text-red-600 hover:underline" onClick={() => setRefunding(s)}>Refund</button>
                  )}
                </td>
              </tr>
            ))}
            {sales.length === 0 && <Empty cols={9}>No sales match these filters.</Empty>}
          </tbody>
        </table>
      </div>

      {selected && <Receipt sale={selected} onClose={() => setSelected(null)} />}
      {refunding && (
        <RefundDialog
          sale={refunding}
          onClose={() => setRefunding(null)}
          onDone={() => {
            setRefunding(null);
            setReloadKey((k) => k + 1);
          }}
        />
      )}
    </div>
  );
}

function RefundDialog({ sale, onClose, onDone }: { sale: Sale; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api(`/api/sales/${sale.id}/refund`, { method: "POST", body: JSON.stringify({ reason }) });
      onDone();
    } catch (err) {
      setError(errMsg(err));
      setBusy(false);
    }
  }
  return (
    <Modal title={`Refund ${sale.invoice_no}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3 text-sm">
        <p>
          Refund <strong>{money(sale.total)}</strong> by <strong className="capitalize">{sale.payment_method}</strong>. All{" "}
          {sale.items.reduce((n, i) => n + i.quantity, 0)} items go back into stock.
          {sale.payment_method === "cash" && " The cash comes out of your open shift's drawer."}
        </p>
        <Field label="Reason">
          <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} required autoFocus placeholder="e.g. damaged item, wrong product" />
        </Field>
        <ErrorText error={error} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="rounded-md bg-red-600 px-4 py-2 font-medium text-white hover:bg-red-700 disabled:opacity-50" disabled={busy}>
            Confirm refund
          </button>
        </div>
      </form>
    </Modal>
  );
}
