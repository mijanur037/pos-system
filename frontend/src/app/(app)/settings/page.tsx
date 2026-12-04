"use client";

import { useState } from "react";
import { useSession } from "@/components/AppShell";
import { ErrorText, Field, PageHeader } from "@/components/ui";
import { api, errMsg, type StoreSettings } from "@/lib/api";

export default function SettingsPage() {
  const { settings, reloadSettings } = useSession();
  const [f, setF] = useState<StoreSettings>(settings);
  const [taxPct, setTaxPct] = useState(String(Number(settings.tax_rate) * 100));
  const [pointsPer100, setPointsPer100] = useState(String(Number(settings.loyalty_points_per_unit) * 100));
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  const set = (k: keyof StoreSettings) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setSaved(false);
    setF({ ...f, [k]: e.target.value });
  };

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    try {
      await api("/api/settings", {
        method: "PUT",
        body: JSON.stringify({
          ...f,
          address: f.address || null,
          phone: f.phone || null,
          email: f.email || null,
          receipt_footer: f.receipt_footer || null,
          tax_rate: (Number(taxPct || 0) / 100).toFixed(4),
          loyalty_points_per_unit: (Number(pointsPer100 || 0) / 100).toFixed(4),
        }),
      });
      await reloadSettings();
      setSaved(true);
    } catch (err) {
      setError(errMsg(err));
    }
  }

  return (
    <form onSubmit={save} className="max-w-2xl space-y-5">
      <PageHeader title="Store settings" />

      <section className="card space-y-3">
        <h2 className="font-semibold">Store details</h2>
        <p className="text-sm text-slate-500">Printed at the top of every receipt.</p>
        <Field label="Store name"><input className="input" value={f.store_name} onChange={set("store_name")} required /></Field>
        <Field label="Address"><input className="input" value={f.address ?? ""} onChange={set("address")} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Phone"><input className="input" value={f.phone ?? ""} onChange={set("phone")} /></Field>
          <Field label="Email"><input className="input" type="email" value={f.email ?? ""} onChange={set("email")} /></Field>
        </div>
        <Field label="Receipt footer" hint="e.g. return policy, thank-you note, BIN/VAT registration no.">
          <textarea className="input" rows={2} value={f.receipt_footer ?? ""} onChange={set("receipt_footer")} />
        </Field>
      </section>

      <section className="card space-y-3">
        <h2 className="font-semibold">Money</h2>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Currency symbol"><input className="input" value={f.currency_symbol} onChange={set("currency_symbol")} required maxLength={8} /></Field>
          <Field label="Currency code"><input className="input uppercase" value={f.currency_code} onChange={set("currency_code")} required minLength={3} maxLength={3} /></Field>
          <Field label="VAT / tax rate (%)" hint="Added on top of prices">
            <input className="input" type="number" min="0" max="100" step="0.01" value={taxPct} onChange={(e) => { setSaved(false); setTaxPct(e.target.value); }} />
          </Field>
        </div>
        <Field label={`Loyalty points per ${f.currency_symbol}100 spent`} hint="0 turns loyalty points off">
          <input className="input w-40" type="number" min="0" step="0.1" value={pointsPer100} onChange={(e) => { setSaved(false); setPointsPer100(e.target.value); }} />
        </Field>
      </section>

      <section className="card space-y-2">
        <h2 className="font-semibold">Cash control</h2>
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            checked={f.require_shift}
            onChange={(e) => { setSaved(false); setF({ ...f, require_shift: e.target.checked }); }}
          />
          <span>
            Require cashiers to open a shift (count the drawer) before selling
            <span className="block text-xs text-slate-500">Recommended. Turning this off also turns off end-of-day cash reconciliation.</span>
          </span>
        </label>
      </section>

      <ErrorText error={error} />
      <div className="flex items-center gap-3">
        <button className="btn-primary">Save settings</button>
        {saved && <span className="text-sm text-green-700">Saved.</span>}
      </div>
    </form>
  );
}
