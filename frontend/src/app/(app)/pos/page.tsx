"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSettings, useUser } from "@/components/AppShell";
import Receipt, { Row } from "@/components/Receipt";
import { Field, Modal } from "@/components/ui";
import {
  api,
  errMsg,
  fmtDateTime,
  money,
  type Category,
  type Customer,
  type LiveShift,
  type PaymentMethod,
  type Product,
  type Sale,
  type Shift,
} from "@/lib/api";

type CartLine = { product: Product; qty: number };
type HeldSale = { id: string; at: string; lines: CartLine[]; customer: Customer | null; discount: string };

const round2 = (n: number) => Math.round(n * 100) / 100;

export default function RegisterPage() {
  const user = useUser();
  const settings = useSettings();
  const [shift, setShift] = useState<LiveShift | null | undefined>(undefined);
  const [shiftError, setShiftError] = useState("");

  const loadShift = useCallback(() => {
    api<LiveShift | null>("/api/shifts/current").then(setShift).catch((e) => setShiftError(errMsg(e)));
  }, []);
  useEffect(loadShift, [loadShift]);

  if (shift === undefined) return <p className="text-slate-500">{shiftError || "Loading…"}</p>;
  if (!shift && settings.require_shift) return <OpenShift onOpened={setShift} />;
  return <Register key={user.id} shift={shift} onShiftChange={loadShift} />;
}

// ---------------------------------------------------------------- Open shift
function OpenShift({ onOpened }: { onOpened: (s: LiveShift) => void }) {
  const [cash, setCash] = useState("");
  const [error, setError] = useState("");
  async function open(e: React.FormEvent) {
    e.preventDefault();
    try {
      onOpened(await api<LiveShift>("/api/shifts/open", { method: "POST", body: JSON.stringify({ opening_cash: cash || "0" }) }));
    } catch (err) {
      setError(errMsg(err));
    }
  }
  return (
    <div className="flex h-full items-center justify-center">
      <form onSubmit={open} className="card w-96 space-y-4">
        <h1 className="text-xl font-semibold">Start your shift</h1>
        <p className="text-sm text-slate-600">Count the cash in the drawer before you start selling.</p>
        <Field label="Opening cash in drawer">
          <input className="input text-lg" type="number" min="0" step="0.01" value={cash} onChange={(e) => setCash(e.target.value)} autoFocus required />
        </Field>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button className="btn-primary w-full py-3">Open shift</button>
      </form>
    </div>
  );
}

// ---------------------------------------------------------------- Register
function Register({ shift, onShiftChange }: { shift: LiveShift | null; onShiftChange: () => void }) {
  const user = useUser();
  const settings = useSettings();
  const taxRate = Number(settings.tax_rate);
  const heldKey = `pos_held_${user.id}`;

  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [discount, setDiscount] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [paid, setPaid] = useState("");
  const [payRef, setPayRef] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState<Sale | null>(null);
  // Register only renders client-side (after AppShell has loaded the session), so localStorage is available
  const [held, setHeld] = useState<HeldSale[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(heldKey) ?? "[]");
    } catch {
      return [];
    }
  });
  const [showHeld, setShowHeld] = useState(false);
  const [closing, setClosing] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);
  const customerRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api<Category[]>("/api/categories").then(setCategories).catch(() => {});
  }, []);

  useEffect(() => {
    const params = new URLSearchParams();
    if (query) params.set("q", query);
    if (categoryId) params.set("category_id", String(categoryId));
    const t = setTimeout(() => {
      api<Product[]>(`/api/products?${params}`).then(setProducts).catch((e) => setError(errMsg(e)));
    }, 150);
    return () => clearTimeout(t);
  }, [query, categoryId, reloadKey]);

  const saveHeld = (h: HeldSale[]) => {
    setHeld(h);
    localStorage.setItem(heldKey, JSON.stringify(h));
  };

  const add = useCallback((product: Product) => {
    setError("");
    setCart((c) => {
      const line = c.find((l) => l.product.id === product.id);
      if ((line?.qty ?? 0) + 1 > product.stock_qty) {
        setError(`Only ${product.stock_qty} ${product.unit} of ${product.name} in stock`);
        return c;
      }
      return line
        ? c.map((l) => (l.product.id === product.id ? { ...l, qty: l.qty + 1 } : l))
        : [...c, { product, qty: 1 }];
    });
  }, []);

  function setQty(id: number, qty: number) {
    setCart((c) =>
      qty <= 0
        ? c.filter((l) => l.product.id !== id)
        : c.map((l) => (l.product.id === id ? { ...l, qty: Math.min(qty, l.product.stock_qty) } : l)),
    );
  }

  // Barcode scanners type the code then press Enter
  async function onSearchEnter() {
    const code = query.trim();
    if (!code) return;
    try {
      add(await api<Product>(`/api/products/barcode/${encodeURIComponent(code)}`));
      setQuery("");
    } catch {
      if (products.length === 1) {
        add(products[0]);
        setQuery("");
      } else setError(`No product with barcode/SKU "${code}"`);
    }
  }

  const subtotal = useMemo(() => cart.reduce((s, l) => s + Number(l.product.price) * l.qty, 0), [cart]);
  const disc = Math.min(Number(discount) || 0, subtotal);
  const tax = round2((subtotal - disc) * taxRate);
  const total = round2(subtotal - disc + tax);
  const paidNum = method === "cash" ? Number(paid) || 0 : total;
  const canCharge = cart.length > 0 && !busy && (method !== "cash" || paidNum >= total);

  function resetSale() {
    setCart([]);
    setCustomer(null);
    setDiscount("");
    setPaid("");
    setPayRef("");
    setMethod("cash");
  }

  const checkout = useCallback(async () => {
    if (!canCharge) return;
    setBusy(true);
    setError("");
    try {
      const sale = await api<Sale>("/api/sales", {
        method: "POST",
        body: JSON.stringify({
          items: cart.map((l) => ({ product_id: l.product.id, quantity: l.qty })),
          customer_id: customer?.id ?? null,
          discount: disc.toFixed(2),
          payment_method: method,
          paid_amount: paidNum.toFixed(2),
          payment_ref: payRef || null,
        }),
      });
      setReceipt(sale);
      resetSale();
      setReloadKey((k) => k + 1);
      onShiftChange();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  }, [canCharge, cart, customer, disc, method, paidNum, payRef, onShiftChange]);

  function hold() {
    if (!cart.length) return;
    saveHeld([...held, { id: crypto.randomUUID(), at: new Date().toISOString(), lines: cart, customer, discount }]);
    resetSale();
  }

  function resume(h: HeldSale) {
    const rest = held.filter((x) => x.id !== h.id);
    // Park whatever is in the cart now so resuming never loses a sale
    if (cart.length) rest.push({ id: crypto.randomUUID(), at: new Date().toISOString(), lines: cart, customer, discount });
    saveHeld(rest);
    setCart(h.lines);
    setCustomer(h.customer);
    setDiscount(h.discount);
    setShowHeld(false);
  }

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (receipt || closing) return;
      if (e.key === "F2") { e.preventDefault(); searchRef.current?.focus(); }
      if (e.key === "F4") { e.preventDefault(); customerRef.current?.focus(); }
      if (e.key === "F8") { e.preventDefault(); hold(); }
      if (e.key === "F9" || (e.ctrlKey && e.key === "Enter")) { e.preventDefault(); checkout(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const quickCash = useMemo(() => {
    if (total <= 0) return [];
    const opts = new Set<number>([total]);
    for (const n of [10, 50, 100, 500, 1000]) opts.add(Math.ceil(total / n) * n);
    return [...opts].sort((a, b) => a - b).slice(0, 5);
  }, [total]);

  return (
    <div className="flex h-[calc(100vh-3rem)] flex-col gap-3">
      {/* Shift bar */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 rounded-lg bg-white px-4 py-2 text-sm ring-1 ring-slate-200">
        {shift ? (
          <>
            <span>
              <span className="text-slate-500">Shift opened</span> {fmtDateTime(shift.opened_at)}
            </span>
            <span>
              <span className="text-slate-500">Sales</span> {shift.live_sales_count}
            </span>
            <span>
              <span className="text-slate-500">Cash in drawer</span> {money(shift.live_expected_cash)}
            </span>
          </>
        ) : (
          <span className="text-slate-500">No shift open (shifts are optional in Settings)</span>
        )}
        <span className="hidden text-xs text-slate-400 lg:inline">F2 search · F4 customer · F8 hold · F9 charge</span>
        <div className="ml-auto flex gap-2">
          <button className="btn-secondary py-1" onClick={() => setShowHeld(true)} disabled={!held.length}>
            Held sales ({held.length})
          </button>
          {shift && (
            <button className="btn-secondary py-1" onClick={() => setClosing(true)}>
              Close shift
            </button>
          )}
        </div>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-[1fr_400px] gap-4">
        {/* Product picker */}
        <section className="flex min-h-0 flex-col">
          <input
            ref={searchRef}
            className="input mb-3 text-base"
            placeholder="Search name / SKU, or scan barcode and press Enter  (F2)"
            value={query}
            autoFocus
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && onSearchEnter()}
          />
          <div className="mb-3 flex flex-wrap gap-1.5">
            <Chip active={categoryId === null} onClick={() => setCategoryId(null)}>All</Chip>
            {categories.filter((c) => c.product_count > 0).map((c) => (
              <Chip key={c.id} active={categoryId === c.id} onClick={() => setCategoryId(c.id)}>
                {c.name}
              </Chip>
            ))}
          </div>
          <div className="grid min-h-0 grid-cols-[repeat(auto-fill,minmax(150px,1fr))] content-start gap-2.5 overflow-auto pb-4">
            {products.map((p) => (
              <button
                key={p.id}
                onClick={() => add(p)}
                disabled={p.stock_qty <= 0}
                className="card flex flex-col items-start gap-0.5 p-3 text-left transition hover:ring-blue-400 disabled:opacity-40"
              >
                <span className="text-[11px] text-slate-500">{p.category?.name ?? "Uncategorised"}</span>
                <span className="text-sm font-medium leading-tight">{p.name}</span>
                <span className="mt-auto pt-1.5 font-semibold tabular-nums">{money(p.price)}</span>
                <span className={`text-[11px] ${p.stock_qty <= p.low_stock_threshold ? "font-medium text-amber-700" : "text-slate-400"}`}>
                  {p.stock_qty <= 0 ? "Out of stock" : `${p.stock_qty} ${p.unit} left`}
                </span>
              </button>
            ))}
            {products.length === 0 && <p className="text-sm text-slate-500">No products found.</p>}
          </div>
        </section>

        {/* Cart */}
        <section className="card flex min-h-0 flex-col p-0">
          <div className="border-b border-slate-200 px-4 py-3">
            <CustomerPicker value={customer} onChange={setCustomer} inputRef={customerRef} />
          </div>
          <div className="min-h-0 flex-1 overflow-auto px-4">
            {cart.length === 0 && <p className="py-8 text-center text-sm text-slate-400">Scan or tap a product to start a sale</p>}
            {cart.map((l) => (
              <div key={l.product.id} className="flex items-center gap-2 border-b border-slate-100 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{l.product.name}</div>
                  <div className="text-xs text-slate-500">{money(l.product.price)} / {l.product.unit}</div>
                </div>
                <button className="h-7 w-7 rounded border border-slate-300" onClick={() => setQty(l.product.id, l.qty - 1)} aria-label="Decrease">−</button>
                <input
                  className="w-10 rounded border border-slate-300 text-center text-sm"
                  value={l.qty}
                  aria-label="Quantity"
                  onChange={(e) => setQty(l.product.id, parseInt(e.target.value) || 0)}
                />
                <button className="h-7 w-7 rounded border border-slate-300" onClick={() => setQty(l.product.id, l.qty + 1)} aria-label="Increase">+</button>
                <div className="w-20 text-right text-sm font-medium tabular-nums">{money(Number(l.product.price) * l.qty)}</div>
              </div>
            ))}
          </div>

          <div className="space-y-2.5 border-t border-slate-200 px-4 py-3 text-sm">
            <Row label="Subtotal" value={money(subtotal)} />
            <div className="flex items-center justify-between">
              <span>Discount</span>
              <input className="input w-28 py-1 text-right" type="number" min="0" step="0.01" placeholder="0.00" value={discount} onChange={(e) => setDiscount(e.target.value)} />
            </div>
            {taxRate > 0 && <Row label={`VAT (${round2(taxRate * 100)}%)`} value={money(tax)} />}
            <div className="flex justify-between text-xl font-semibold">
              <span>Total</span>
              <span className="tabular-nums">{money(total)}</span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {(["cash", "card", "mobile"] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => setMethod(m)}
                  className={`rounded-md border py-2 capitalize ${method === m ? "border-blue-600 bg-blue-50 font-medium text-blue-700" : "border-slate-300"}`}
                >
                  {m === "mobile" ? "Mobile pay" : m}
                </button>
              ))}
            </div>
            {method === "cash" ? (
              <>
                <div className="flex items-center justify-between">
                  <span>Cash received</span>
                  <input className="input w-32 py-1 text-right" type="number" min="0" step="0.01" value={paid} onChange={(e) => setPaid(e.target.value)} />
                </div>
                {quickCash.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {quickCash.map((v, i) => (
                      <button key={v} className="rounded border border-slate-300 px-2 py-1 text-xs hover:bg-slate-50" onClick={() => setPaid(v.toFixed(2))}>
                        {i === 0 ? "Exact" : money(v)}
                      </button>
                    ))}
                  </div>
                )}
                {paidNum >= total && total > 0 && <Row label="Change" value={money(paidNum - total)} bold />}
              </>
            ) : (
              <div className="flex items-center justify-between gap-2">
                <span className="shrink-0">{method === "card" ? "Card slip no." : "Transaction ID"}</span>
                <input className="input py-1" value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="optional" />
              </div>
            )}

            {error && <p className="text-red-600" role="alert">{error}</p>}
            <div className="flex gap-2 pt-1">
              <button className="btn-secondary" onClick={resetSale} disabled={!cart.length}>Clear</button>
              <button className="btn-secondary" onClick={hold} disabled={!cart.length} title="F8">Hold</button>
              <button className="btn-primary flex-1 py-3 text-base" disabled={!canCharge} onClick={checkout} title="F9">
                {busy ? "Processing…" : `Charge ${money(total)}`}
              </button>
            </div>
          </div>
        </section>
      </div>

      {receipt && <Receipt sale={receipt} onClose={() => { setReceipt(null); searchRef.current?.focus(); }} closeLabel="New sale" />}

      {showHeld && (
        <Modal title="Held sales" onClose={() => setShowHeld(false)}>
          <ul className="divide-y divide-slate-100">
            {held.map((h) => (
              <li key={h.id} className="flex items-center gap-3 py-2 text-sm">
                <div className="flex-1">
                  <div className="font-medium">
                    {h.lines.reduce((n, l) => n + l.qty, 0)} items · {money(h.lines.reduce((s, l) => s + Number(l.product.price) * l.qty, 0))}
                  </div>
                  <div className="text-xs text-slate-500">
                    {fmtDateTime(h.at)}
                    {h.customer && ` · ${h.customer.name}`}
                  </div>
                </div>
                <button className="text-red-600 hover:underline" onClick={() => saveHeld(held.filter((x) => x.id !== h.id))}>Discard</button>
                <button className="btn-primary py-1" onClick={() => resume(h)}>Resume</button>
              </li>
            ))}
          </ul>
        </Modal>
      )}

      {closing && shift && <CloseShift shift={shift} onClose={() => setClosing(false)} onClosed={onShiftChange} />}
    </div>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={`rounded-full px-3 py-1 text-xs font-medium ${active ? "bg-slate-900 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100"}`}
    >
      {children}
    </button>
  );
}

// ---------------------------------------------------------------- Customer picker
function CustomerPicker({
  value,
  onChange,
  inputRef,
}: {
  value: Customer | null;
  onChange: (c: Customer | null) => void;
  inputRef: React.RefObject<HTMLInputElement | null>;
}) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Customer[]>([]);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    if (!q.trim()) return;
    const t = setTimeout(() => {
      api<Customer[]>(`/api/customers?q=${encodeURIComponent(q)}&limit=8`).then(setResults).catch(() => {});
    }, 200);
    return () => clearTimeout(t);
  }, [q]);

  if (value) {
    return (
      <div className="flex items-center gap-2 text-sm">
        <div className="flex-1">
          <div className="font-medium">{value.name}</div>
          <div className="text-xs text-slate-500">
            {value.phone ?? "No phone"} · {value.loyalty_points} pts
          </div>
        </div>
        <button className="text-xs text-slate-500 hover:text-red-600" onClick={() => onChange(null)}>Remove</button>
      </div>
    );
  }

  return (
    <div className="relative">
      <div className="flex gap-2">
        <input
          ref={inputRef}
          className="input py-1.5"
          placeholder="Customer: name or phone (F4) — optional"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <button className="btn-secondary px-3 py-1" onClick={() => setAdding(true)} title="New customer">+ New</button>
      </div>
      {q.trim() && results.length > 0 && (
        <ul className="absolute inset-x-0 top-full z-20 mt-1 max-h-60 overflow-auto rounded-md bg-white text-sm shadow-lg ring-1 ring-slate-200">
          {results.map((c) => (
            <li key={c.id}>
              <button
                className="w-full px-3 py-2 text-left hover:bg-slate-50"
                onClick={() => {
                  onChange(c);
                  setQ("");
                  setResults([]);
                }}
              >
                {c.name} <span className="text-xs text-slate-500">{c.phone}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {adding && (
        <QuickCustomer
          initial={q}
          onClose={() => setAdding(false)}
          onCreated={(c) => {
            onChange(c);
            setQ("");
            setAdding(false);
          }}
        />
      )}
    </div>
  );
}

function QuickCustomer({ initial, onClose, onCreated }: { initial: string; onClose: () => void; onCreated: (c: Customer) => void }) {
  const isPhone = /^[+\d\s-]+$/.test(initial);
  const [name, setName] = useState(isPhone ? "" : initial);
  const [phone, setPhone] = useState(isPhone ? initial : "");
  const [error, setError] = useState("");
  async function save(e: React.FormEvent) {
    e.preventDefault();
    try {
      onCreated(await api<Customer>("/api/customers", { method: "POST", body: JSON.stringify({ name, phone: phone || null }) }));
    } catch (err) {
      setError(errMsg(err));
    }
  }
  return (
    <Modal title="New customer" onClose={onClose} width="w-96">
      <form onSubmit={save} className="space-y-3">
        <Field label="Name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} required autoFocus /></Field>
        <Field label="Phone"><input className="input" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button className="btn-primary w-full">Add customer</button>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------- Close shift
function CloseShift({ shift, onClose, onClosed }: { shift: LiveShift; onClose: () => void; onClosed: () => void }) {
  const [counted, setCounted] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState<Shift | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      setResult(await api<Shift>("/api/shifts/close", { method: "POST", body: JSON.stringify({ counted_cash: counted, notes: notes || null }) }));
    } catch (err) {
      setError(errMsg(err));
    }
  }

  if (result) {
    const diff = Number(result.counted_cash) - Number(result.expected_cash);
    return (
      <Modal title="Shift closed" onClose={onClosed}>
        <div className="space-y-1.5 text-sm">
          <Row label="Sales" value={String(result.sales_count)} />
          <Row label="Cash sales" value={money(result.cash_sales ?? 0)} />
          <Row label="Card sales" value={money(result.card_sales ?? 0)} />
          <Row label="Mobile sales" value={money(result.mobile_sales ?? 0)} />
          <hr className="my-2" />
          <Row label="Expected cash" value={money(result.expected_cash ?? 0)} />
          <Row label="Counted cash" value={money(result.counted_cash ?? 0)} />
          <div className={`flex justify-between font-semibold ${diff === 0 ? "text-green-700" : "text-red-600"}`}>
            <span>{diff === 0 ? "Drawer balanced" : diff < 0 ? "Short" : "Over"}</span>
            <span>{money(Math.abs(diff))}</span>
          </div>
          <div className="flex gap-2 pt-3">
            <button className="btn-secondary flex-1" onClick={() => window.print()}>Print</button>
            <button className="btn-primary flex-1" onClick={onClosed}>Done</button>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title="Close shift" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3 text-sm">
        <div className="space-y-1.5 rounded-md bg-slate-50 p-3">
          <Row label="Opening cash" value={money(shift.opening_cash)} />
          <Row label="+ Cash sales" value={money(shift.live_cash_sales)} />
          <Row label="− Cash refunds" value={money(shift.live_cash_refunds)} />
          <Row label="Expected in drawer" value={money(shift.live_expected_cash)} bold />
          <div className="pt-1 text-xs text-slate-500">
            Card {money(shift.live_card_sales)} · Mobile {money(shift.live_mobile_sales)} · {shift.live_sales_count} sales
          </div>
        </div>
        <Field label="Counted cash in drawer">
          <input className="input text-lg" type="number" min="0" step="0.01" value={counted} onChange={(e) => setCounted(e.target.value)} required autoFocus />
        </Field>
        <Field label="Notes (optional)">
          <input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        {error && <p className="text-red-600">{error}</p>}
        <button className="btn-primary w-full py-2.5">Close shift</button>
      </form>
    </Modal>
  );
}
