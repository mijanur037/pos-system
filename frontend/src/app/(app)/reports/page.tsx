"use client";

import { useEffect, useState } from "react";
import BarChart, { HBarList } from "@/components/BarChart";
import { ErrorText, PageHeader, Stat } from "@/components/ui";
import { api, daysAgo, download, errMsg, isoDate, money, type SummaryReport } from "@/lib/api";

const PRESETS: { label: string; range: () => [string, string] }[] = [
  { label: "Today", range: () => [isoDate(), isoDate()] },
  { label: "Yesterday", range: () => [daysAgo(1), daysAgo(1)] },
  { label: "Last 7 days", range: () => [daysAgo(6), isoDate()] },
  { label: "Last 30 days", range: () => [daysAgo(29), isoDate()] },
  {
    label: "This month",
    range: () => {
      const d = new Date();
      return [isoDate(new Date(d.getFullYear(), d.getMonth(), 1)), isoDate()];
    },
  },
];

const pct = (part: number, whole: number) => (whole ? `${((part / whole) * 100).toFixed(1)}%` : "—");

export default function ReportsPage() {
  const [[start, end], setRange] = useState<[string, string]>(PRESETS[3].range());
  const [report, setReport] = useState<SummaryReport | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api<SummaryReport>(`/api/reports/summary?start=${start}&end=${end}`)
      .then((r) => {
        setReport(r);
        setError("");
      })
      .catch((e) => setError(errMsg(e)));
  }, [start, end]);

  const r = report;
  const net = r ? Number(r.net_revenue) - Number(r.tax) : 0;

  return (
    <div className="space-y-5">
      <PageHeader title="Reports">
        <div className="flex flex-wrap items-center gap-1.5">
          {PRESETS.map((p) => {
            const [s, e] = p.range();
            const active = s === start && e === end;
            return (
              <button
                key={p.label}
                onClick={() => setRange([s, e])}
                className={`rounded-full px-3 py-1 text-xs font-medium ${active ? "bg-slate-900 text-white" : "bg-white ring-1 ring-slate-200 hover:bg-slate-100"}`}
              >
                {p.label}
              </button>
            );
          })}
          <input type="date" className="input w-36 py-1" value={start} onChange={(e) => setRange([e.target.value, end])} aria-label="Start date" />
          <span className="text-sm">to</span>
          <input type="date" className="input w-36 py-1" value={end} onChange={(e) => setRange([start, e.target.value])} aria-label="End date" />
          <button className="btn-secondary py-1" onClick={() => download(`/api/sales/export.csv?start=${start}&end=${end}`)}>
            Export sales CSV
          </button>
        </div>
      </PageHeader>
      <ErrorText error={error} />

      {r && (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat label="Revenue" value={money(r.net_revenue)} sub={`${r.sales_count} sales · ${r.items_sold} items`} />
            <Stat label="Gross profit" value={money(r.gross_profit)} sub={`${pct(Number(r.gross_profit), net)} margin (excl. VAT)`} tone={Number(r.gross_profit) < 0 ? "bad" : undefined} />
            <Stat label="Average sale" value={money(r.avg_ticket)} />
            <Stat
              label="Refunds"
              value={money(r.refunds_amount)}
              sub={`${r.refunds_count} refunded sales`}
              tone={r.refunds_count ? "warn" : undefined}
            />
          </div>

          <div className="card">
            <BarChart
              title="Revenue by day"
              format={(v) => money(v)}
              data={r.daily.map((d) => {
                const label = new Date(d.date + "T00:00:00").toLocaleDateString(undefined, { day: "numeric", month: "short" });
                return { label, value: Number(d.revenue), tooltip: `${label}: ${money(d.revenue)} · ${d.sales_count} sales · ${d.items_sold} items` };
              })}
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <div className="card">
              <h2 className="mb-3 font-semibold">By payment method</h2>
              <HBarList format={money} rows={r.by_payment.map((b) => ({ key: b.key, value: Number(b.revenue), sub: `${b.count}` }))} />
            </div>
            <div className="card">
              <h2 className="mb-3 font-semibold">By cashier</h2>
              <HBarList format={money} rows={r.by_cashier.map((b) => ({ key: b.key, value: Number(b.revenue), sub: `${b.count}` }))} />
            </div>
            <div className="card">
              <h2 className="mb-3 font-semibold">Money summary</h2>
              <dl className="space-y-1.5 text-sm">
                {[
                  ["Gross sales", r.gross_sales],
                  ["− Discounts", r.discounts],
                  ["+ VAT collected", r.tax],
                  ["= Revenue", r.net_revenue],
                  ["− Cost of goods", r.cost_of_goods],
                  ["− VAT payable", r.tax],
                  ["= Gross profit", r.gross_profit],
                ].map(([k, v]) => (
                  <div key={k} className={`flex justify-between ${k.startsWith("=") ? "border-t border-slate-100 pt-1.5 font-semibold" : ""}`}>
                    <dt>{k}</dt>
                    <dd className="tabular-nums">{money(v)}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-[1fr_2fr]">
            <div className="card">
              <h2 className="mb-3 font-semibold">By category</h2>
              <HBarList format={money} rows={r.by_category.map((b) => ({ key: b.key, value: Number(b.revenue) }))} />
            </div>
            <div className="card overflow-x-auto p-0">
              <h2 className="px-5 pt-5 font-semibold">Top 20 products by revenue</h2>
              <table className="mt-3 w-full">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="th">Product</th>
                    <th className="th">Category</th>
                    <th className="th text-right">Qty</th>
                    <th className="th text-right">Revenue</th>
                    <th className="th text-right">Profit</th>
                    <th className="th text-right">Margin</th>
                  </tr>
                </thead>
                <tbody>
                  {r.top_products.map((p) => (
                    <tr key={`${p.product_id}-${p.product_name}`} className="border-t border-slate-100">
                      <td className="td">{p.product_name}</td>
                      <td className="td text-slate-500">{p.category}</td>
                      <td className="td text-right tabular-nums">{p.quantity}</td>
                      <td className="td text-right tabular-nums">{money(p.revenue)}</td>
                      <td className="td text-right tabular-nums">{money(p.profit)}</td>
                      <td className="td text-right tabular-nums text-slate-500">{pct(Number(p.profit), Number(p.revenue))}</td>
                    </tr>
                  ))}
                  {r.top_products.length === 0 && (
                    <tr><td colSpan={6} className="td py-8 text-center text-slate-500">No sales in this period.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
