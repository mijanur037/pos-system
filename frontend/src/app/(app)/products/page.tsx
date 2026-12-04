"use client";

import { useEffect, useState } from "react";
import { isManager, useUser } from "@/components/AppShell";
import { Badge, Empty, ErrorText, Field, Modal, PageHeader } from "@/components/ui";
import { api, download, errMsg, money, type Category, type MovementReason, type Product } from "@/lib/api";

type Form = {
  id?: number;
  sku: string;
  barcode: string;
  name: string;
  unit: string;
  category_id: string;
  price: string;
  cost: string;
  stock_qty: string;
  low_stock_threshold: string;
};

const EMPTY: Form = { sku: "", barcode: "", name: "", unit: "pcs", category_id: "", price: "", cost: "", stock_qty: "0", low_stock_threshold: "5" };

export default function ProductsPage() {
  const user = useUser();
  const canEdit = isManager(user);
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [q, setQ] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [status, setStatus] = useState<"active" | "all">("active");
  // Client-only render (inside AppShell), so reading the URL in the initializer is safe
  const [lowOnly, setLowOnly] = useState(() => new URLSearchParams(window.location.search).has("low_stock"));
  const [form, setForm] = useState<Form | null>(null);
  const [stockFor, setStockFor] = useState<Product | null>(null);
  const [catOpen, setCatOpen] = useState(false);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const reload = () => setReloadKey((k) => k + 1);

  useEffect(() => {
    const p = new URLSearchParams({ active_only: String(status === "active"), low_stock: String(lowOnly) });
    if (q) p.set("q", q);
    if (categoryId) p.set("category_id", categoryId);
    const t = setTimeout(() => api<Product[]>(`/api/products?${p}`).then(setProducts).catch((e) => setError(errMsg(e))), 150);
    return () => clearTimeout(t);
  }, [q, categoryId, status, lowOnly, reloadKey]);

  useEffect(() => {
    api<Category[]>("/api/categories").then(setCategories).catch(() => {});
  }, [reloadKey]);

  async function toggleActive(p: Product) {
    try {
      await api(`/api/products/${p.id}`, { method: "PATCH", body: JSON.stringify({ is_active: !p.is_active }) });
      reload();
    } catch (e) {
      setError(errMsg(e));
    }
  }

  const stockValue = products.reduce((s, p) => s + Number(p.cost) * p.stock_qty, 0);

  return (
    <div>
      <PageHeader title="Products">
        {canEdit && <button className="btn-secondary" onClick={() => download("/api/products/export.csv")}>Export CSV</button>}
        {canEdit && <button className="btn-secondary" onClick={() => setCatOpen(true)}>Categories</button>}
        {canEdit && <button className="btn-primary" onClick={() => setForm({ ...EMPTY })}>+ Product</button>}
      </PageHeader>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input className="input w-72" placeholder="Search name, SKU or barcode…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input w-52" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
          <option value="">All categories</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.product_count})</option>)}
        </select>
        <select className="input w-36" value={status} onChange={(e) => setStatus(e.target.value as "active" | "all")}>
          <option value="active">Active only</option>
          <option value="all">Include inactive</option>
        </select>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={lowOnly} onChange={(e) => setLowOnly(e.target.checked)} /> Low stock only
        </label>
        <span className="ml-auto text-sm text-slate-500">
          {products.length} products{canEdit && ` · stock value ${money(stockValue)}`}
        </span>
      </div>
      <ErrorText error={error} />

      <div className="card overflow-x-auto p-0">
        <table className="w-full">
          <thead className="bg-slate-50">
            <tr>
              <th className="th">SKU</th>
              <th className="th">Name</th>
              <th className="th">Category</th>
              <th className="th text-right">Price</th>
              {canEdit && <th className="th text-right">Cost</th>}
              {canEdit && <th className="th text-right">Margin</th>}
              <th className="th text-right">Stock</th>
              <th className="th">Status</th>
              {canEdit && <th className="th" />}
            </tr>
          </thead>
          <tbody>
            {products.map((p) => {
              const margin = Number(p.price) ? ((Number(p.price) - Number(p.cost)) / Number(p.price)) * 100 : 0;
              const low = p.stock_qty <= p.low_stock_threshold;
              return (
                <tr key={p.id} className="border-t border-slate-100 hover:bg-slate-50">
                  <td className="td font-mono text-xs">{p.sku}</td>
                  <td className="td">
                    {p.name}
                    {p.barcode && <div className="font-mono text-[11px] text-slate-400">{p.barcode}</div>}
                  </td>
                  <td className="td text-slate-500">{p.category?.name ?? "—"}</td>
                  <td className="td text-right tabular-nums">{money(p.price)}</td>
                  {canEdit && <td className="td text-right tabular-nums text-slate-500">{money(p.cost)}</td>}
                  {canEdit && <td className="td text-right tabular-nums text-slate-500">{margin.toFixed(0)}%</td>}
                  <td className={`td text-right tabular-nums ${low ? "font-semibold text-amber-700" : ""}`}>
                    {p.stock_qty} <span className="text-xs font-normal text-slate-400">{p.unit}</span>
                  </td>
                  <td className="td">
                    {!p.is_active ? <Badge>inactive</Badge> : low ? <Badge tone="amber">low stock</Badge> : <Badge tone="green">active</Badge>}
                  </td>
                  {canEdit && (
                    <td className="td whitespace-nowrap text-right">
                      <button className="mr-3 text-blue-600 hover:underline" onClick={() => setStockFor(p)}>Stock</button>
                      <button
                        className="mr-3 text-blue-600 hover:underline"
                        onClick={() =>
                          setForm({
                            id: p.id, sku: p.sku, barcode: p.barcode ?? "", name: p.name, unit: p.unit,
                            category_id: p.category_id ? String(p.category_id) : "", price: p.price, cost: p.cost,
                            stock_qty: String(p.stock_qty), low_stock_threshold: String(p.low_stock_threshold),
                          })
                        }
                      >
                        Edit
                      </button>
                      <button className="text-slate-500 hover:underline" onClick={() => toggleActive(p)}>
                        {p.is_active ? "Deactivate" : "Activate"}
                      </button>
                    </td>
                  )}
                </tr>
              );
            })}
            {products.length === 0 && <Empty cols={9}>No products match these filters.</Empty>}
          </tbody>
        </table>
      </div>

      {form && <ProductForm form={form} categories={categories} onClose={() => setForm(null)} onSaved={() => { setForm(null); reload(); }} />}
      {stockFor && <StockForm product={stockFor} onClose={() => setStockFor(null)} onSaved={() => { setStockFor(null); reload(); }} />}
      {catOpen && <Categories categories={categories} onClose={() => setCatOpen(false)} onChanged={reload} />}
    </div>
  );
}

function ProductForm({ form: initial, categories, onClose, onSaved }: { form: Form; categories: Category[]; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState(initial);
  const [error, setError] = useState("");
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const body: Record<string, unknown> = {
      sku: form.sku.trim(),
      barcode: form.barcode.trim() || null,
      name: form.name.trim(),
      unit: form.unit.trim() || "pcs",
      category_id: form.category_id ? Number(form.category_id) : null,
      price: form.price,
      cost: form.cost || "0",
      low_stock_threshold: Number(form.low_stock_threshold),
    };
    if (!form.id) body.stock_qty = Number(form.stock_qty);
    try {
      await api(form.id ? `/api/products/${form.id}` : "/api/products", { method: form.id ? "PATCH" : "POST", body: JSON.stringify(body) });
      onSaved();
    } catch (err) {
      setError(errMsg(err));
    }
  }

  return (
    <Modal title={form.id ? "Edit product" : "New product"} onClose={onClose} width="w-[560px]">
      <form onSubmit={save} className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label="SKU"><input className="input" value={form.sku} onChange={set("sku")} required autoFocus /></Field>
          <Field label="Barcode"><input className="input" value={form.barcode} onChange={set("barcode")} placeholder="scan or type" /></Field>
        </div>
        <Field label="Name"><input className="input" value={form.name} onChange={set("name")} required /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Category">
            <select className="input" value={form.category_id} onChange={set("category_id")}>
              <option value="">— None —</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <Field label="Unit" hint="pcs, kg, pack, bottle…"><input className="input" value={form.unit} onChange={set("unit")} /></Field>
          <Field label="Selling price"><input className="input" type="number" step="0.01" min="0" value={form.price} onChange={set("price")} required /></Field>
          <Field label="Cost price"><input className="input" type="number" step="0.01" min="0" value={form.cost} onChange={set("cost")} /></Field>
          {form.id ? (
            <Field label="Stock on hand" hint="Change stock with the Stock button so it's logged">
              <input className="input bg-slate-50" value={form.stock_qty} disabled />
            </Field>
          ) : (
            <Field label="Opening stock"><input className="input" type="number" min="0" value={form.stock_qty} onChange={set("stock_qty")} /></Field>
          )}
          <Field label="Low-stock alert at"><input className="input" type="number" min="0" value={form.low_stock_threshold} onChange={set("low_stock_threshold")} /></Field>
        </div>
        <ErrorText error={error} />
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-primary">Save</button>
        </div>
      </form>
    </Modal>
  );
}

const REASONS: { value: MovementReason; label: string; help: string }[] = [
  { value: "restock", label: "Receive stock", help: "Goods received from a supplier" },
  { value: "damage", label: "Write off", help: "Damaged, expired or lost items" },
  { value: "adjustment", label: "Stock count correction", help: "Use + or − to match a physical count" },
];

function StockForm({ product, onClose, onSaved }: { product: Product; onClose: () => void; onSaved: () => void }) {
  const [reason, setReason] = useState<MovementReason>("restock");
  const [qty, setQty] = useState("");
  const [cost, setCost] = useState(product.cost);
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  const n = parseInt(qty) || 0;
  const after = product.stock_qty + (reason === "damage" ? -Math.abs(n) : n);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api(`/api/products/${product.id}/stock`, {
        method: "POST",
        body: JSON.stringify({
          reason,
          quantity: reason === "adjustment" ? n : Math.abs(n),
          unit_cost: reason === "restock" ? cost : null,
          reference: reference || null,
          note: note || null,
        }),
      });
      onSaved();
    } catch (err) {
      setError(errMsg(err));
    }
  }

  return (
    <Modal title={`Stock: ${product.name}`} onClose={onClose}>
      <form onSubmit={save} className="space-y-3">
        <div className="grid grid-cols-3 gap-2">
          {REASONS.map((r) => (
            <button
              type="button"
              key={r.value}
              onClick={() => setReason(r.value)}
              className={`rounded-md border px-2 py-2 text-sm ${reason === r.value ? "border-blue-600 bg-blue-50 font-medium text-blue-700" : "border-slate-300"}`}
            >
              {r.label}
            </button>
          ))}
        </div>
        <p className="text-xs text-slate-500">{REASONS.find((r) => r.value === reason)?.help}</p>
        <div className="grid grid-cols-2 gap-3">
          <Field label={reason === "adjustment" ? "Change (+/−)" : "Quantity"}>
            <input className="input" type="number" min={reason === "adjustment" ? undefined : 1} value={qty} onChange={(e) => setQty(e.target.value)} required autoFocus />
          </Field>
          {reason === "restock" && (
            <Field label="Unit cost" hint="Updates average cost"><input className="input" type="number" step="0.01" min="0" value={cost} onChange={(e) => setCost(e.target.value)} /></Field>
          )}
          <Field label={reason === "restock" ? "Supplier invoice / PO" : "Reference"}><input className="input" value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
          <Field label="Note"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        </div>
        <div className="rounded-md bg-slate-50 p-3 text-sm">
          On hand: <strong>{product.stock_qty}</strong> → after: <strong className={after < 0 ? "text-red-600" : ""}>{after}</strong> {product.unit}
        </div>
        <ErrorText error={error} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={!n || after < 0}>Save</button>
        </div>
      </form>
    </Modal>
  );
}

function Categories({ categories, onClose, onChanged }: { categories: Category[]; onClose: () => void; onChanged: () => void }) {
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<{ id: number; name: string } | null>(null);
  const [error, setError] = useState("");

  async function run(fn: () => Promise<unknown>) {
    setError("");
    try {
      await fn();
      onChanged();
    } catch (e) {
      setError(errMsg(e));
    }
  }

  return (
    <Modal title="Categories" onClose={onClose}>
      <form
        className="mb-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => api("/api/categories", { method: "POST", body: JSON.stringify({ name }) })).then(() => setName(""));
        }}
      >
        <input className="input" placeholder="New category name" value={name} onChange={(e) => setName(e.target.value)} required />
        <button className="btn-primary">Add</button>
      </form>
      <ErrorText error={error} />
      <ul className="divide-y divide-slate-100 text-sm">
        {categories.map((c) => (
          <li key={c.id} className="flex items-center gap-2 py-2">
            {editing?.id === c.id ? (
              <>
                <input className="input py-1" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} autoFocus />
                <button className="text-blue-600" onClick={() => run(() => api(`/api/categories/${c.id}`, { method: "PUT", body: JSON.stringify({ name: editing.name }) })).then(() => setEditing(null))}>Save</button>
              </>
            ) : (
              <>
                <span className="flex-1">{c.name}</span>
                <span className="text-xs text-slate-400">{c.product_count} products</span>
                <button className="text-blue-600 hover:underline" onClick={() => setEditing({ id: c.id, name: c.name })}>Rename</button>
                <button
                  className="text-red-600 hover:underline"
                  onClick={() => confirm(`Delete "${c.name}"? Its ${c.product_count} products become uncategorised.`) && run(() => api(`/api/categories/${c.id}`, { method: "DELETE" }))}
                >
                  Delete
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
    </Modal>
  );
}
