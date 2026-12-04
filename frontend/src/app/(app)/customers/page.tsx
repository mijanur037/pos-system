"use client";

import { useEffect, useState } from "react";
import Receipt from "@/components/Receipt";
import { Badge, Empty, ErrorText, Field, Modal, PageHeader } from "@/components/ui";
import { api, errMsg, fmtDateTime, money, type CustomerDetail, type Sale } from "@/lib/api";

type Form = { id?: number; name: string; phone: string; email: string; address: string };

export default function CustomersPage() {
  const [customers, setCustomers] = useState<CustomerDetail[]>([]);
  const [q, setQ] = useState("");
  const [form, setForm] = useState<Form | null>(null);
  const [history, setHistory] = useState<CustomerDetail | null>(null);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const t = setTimeout(
      () => api<CustomerDetail[]>(`/api/customers?limit=500${q ? `&q=${encodeURIComponent(q)}` : ""}`).then(setCustomers).catch((e) => setError(errMsg(e))),
      150,
    );
    return () => clearTimeout(t);
  }, [q, reloadKey]);

  return (
    <div>
      <PageHeader title="Customers">
        <input className="input w-64" placeholder="Search name or phone…" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn-primary" onClick={() => setForm({ name: "", phone: "", email: "", address: "" })}>+ Customer</button>
      </PageHeader>
      <ErrorText error={error} />
      <div className="card overflow-x-auto p-0">
        <table className="w-full">
          <thead className="bg-slate-50">
            <tr>
              <th className="th">Name</th>
              <th className="th">Phone</th>
              <th className="th text-right">Visits</th>
              <th className="th text-right">Total spent</th>
              <th className="th text-right">Points</th>
              <th className="th">Last visit</th>
              <th className="th" />
            </tr>
          </thead>
          <tbody>
            {customers.map((c) => (
              <tr key={c.id} className="border-t border-slate-100 hover:bg-slate-50">
                <td className="td font-medium">{c.name}</td>
                <td className="td">{c.phone ?? "—"}</td>
                <td className="td text-right tabular-nums">{c.visits}</td>
                <td className="td text-right tabular-nums">{money(c.total_spent)}</td>
                <td className="td text-right tabular-nums">{c.loyalty_points}</td>
                <td className="td text-slate-500">{c.last_visit ? fmtDateTime(c.last_visit) : "—"}</td>
                <td className="td whitespace-nowrap text-right">
                  <button className="mr-3 text-blue-600 hover:underline" onClick={() => setHistory(c)}>History</button>
                  <button
                    className="text-blue-600 hover:underline"
                    onClick={() => setForm({ id: c.id, name: c.name, phone: c.phone ?? "", email: c.email ?? "", address: c.address ?? "" })}
                  >
                    Edit
                  </button>
                </td>
              </tr>
            ))}
            {customers.length === 0 && <Empty cols={7}>No customers found.</Empty>}
          </tbody>
        </table>
      </div>
      {form && <CustomerForm initial={form} onClose={() => setForm(null)} onSaved={() => { setForm(null); setReloadKey((k) => k + 1); }} />}
      {history && <History customer={history} onClose={() => setHistory(null)} />}
    </div>
  );
}

function CustomerForm({ initial, onClose, onSaved }: { initial: Form; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState(initial);
  const [error, setError] = useState("");
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  async function save(e: React.FormEvent) {
    e.preventDefault();
    try {
      const body = JSON.stringify({ name: f.name, phone: f.phone || null, email: f.email || null, address: f.address || null });
      await api(f.id ? `/api/customers/${f.id}` : "/api/customers", { method: f.id ? "PUT" : "POST", body });
      onSaved();
    } catch (err) {
      setError(errMsg(err));
    }
  }
  return (
    <Modal title={f.id ? "Edit customer" : "New customer"} onClose={onClose}>
      <form onSubmit={save} className="space-y-3">
        <Field label="Name"><input className="input" value={f.name} onChange={set("name")} required autoFocus /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Phone"><input className="input" value={f.phone} onChange={set("phone")} /></Field>
          <Field label="Email"><input className="input" type="email" value={f.email} onChange={set("email")} /></Field>
        </div>
        <Field label="Address"><input className="input" value={f.address} onChange={set("address")} /></Field>
        <ErrorText error={error} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-primary">Save</button>
        </div>
      </form>
    </Modal>
  );
}

function History({ customer, onClose }: { customer: CustomerDetail; onClose: () => void }) {
  const [sales, setSales] = useState<Sale[] | null>(null);
  const [selected, setSelected] = useState<Sale | null>(null);
  useEffect(() => {
    api<Sale[]>(`/api/customers/${customer.id}/sales`).then(setSales).catch(() => setSales([]));
  }, [customer.id]);
  return (
    <Modal title={customer.name} onClose={onClose} width="w-[640px]">
      <p className="mb-3 text-sm text-slate-600">
        {customer.visits} visits · {money(customer.total_spent)} spent · {customer.loyalty_points} loyalty points
      </p>
      {!sales ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : (
        <table className="w-full">
          <tbody>
            {sales.map((s) => (
              <tr key={s.id} className="border-t border-slate-100">
                <td className="td font-mono text-xs">{s.invoice_no}</td>
                <td className="td">{fmtDateTime(s.created_at)}</td>
                <td className="td text-right tabular-nums">{money(s.total)}</td>
                <td className="td">{s.status !== "completed" && <Badge tone="red">{s.status}</Badge>}</td>
                <td className="td text-right"><button className="text-blue-600 hover:underline" onClick={() => setSelected(s)}>View</button></td>
              </tr>
            ))}
            {sales.length === 0 && <Empty cols={5}>No purchases yet.</Empty>}
          </tbody>
        </table>
      )}
      {selected && <Receipt sale={selected} onClose={() => setSelected(null)} />}
    </Modal>
  );
}
