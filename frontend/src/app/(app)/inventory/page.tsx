"use client";

import { useEffect, useState } from "react";
import { Badge, Empty, ErrorText, PageHeader } from "@/components/ui";
import { api, daysAgo, errMsg, fmtDateTime, isoDate, money, type MovementReason, type StockMovement } from "@/lib/api";

const TONE: Record<MovementReason, "green" | "red" | "amber" | "blue" | "gray"> = {
  initial: "gray",
  sale: "blue",
  refund: "amber",
  restock: "green",
  adjustment: "gray",
  damage: "red",
};

export default function InventoryPage() {
  const [rows, setRows] = useState<StockMovement[]>([]);
  const [reason, setReason] = useState<MovementReason | "">("");
  const [start, setStart] = useState(daysAgo(6));
  const [end, setEnd] = useState(isoDate());
  const [error, setError] = useState("");

  useEffect(() => {
    const p = new URLSearchParams({ start, end, limit: "1000" });
    if (reason) p.set("reason", reason);
    api<StockMovement[]>(`/api/products/movements?${p}`).then(setRows).catch((e) => setError(errMsg(e)));
  }, [reason, start, end]);

  const totals = rows.reduce<Record<string, number>>((acc, r) => ((acc[r.reason] = (acc[r.reason] ?? 0) + r.change), acc), {});

  return (
    <div>
      <PageHeader title="Inventory movements">
        <select className="input w-44" value={reason} onChange={(e) => setReason(e.target.value as MovementReason | "")}>
          <option value="">All movements</option>
          <option value="restock">Received</option>
          <option value="sale">Sold</option>
          <option value="refund">Refund returns</option>
          <option value="damage">Written off</option>
          <option value="adjustment">Count corrections</option>
          <option value="initial">Opening stock</option>
        </select>
        <input type="date" className="input w-40" value={start} onChange={(e) => setStart(e.target.value)} />
        <span className="text-sm">to</span>
        <input type="date" className="input w-40" value={end} onChange={(e) => setEnd(e.target.value)} />
      </PageHeader>
      <p className="mb-3 text-sm text-slate-600">
        {Object.entries(totals).map(([k, v]) => (
          <span key={k} className="mr-4 capitalize">
            {k}: <strong className="tabular-nums">{v > 0 ? `+${v}` : v}</strong>
          </span>
        ))}
        {rows.length === 1000 && <span className="text-amber-700">Showing the latest 1000. Narrow the date range to see more.</span>}
      </p>
      <ErrorText error={error} />
      <div className="card overflow-x-auto p-0">
        <table className="w-full">
          <thead className="bg-slate-50">
            <tr>
              <th className="th">When</th>
              <th className="th">Product</th>
              <th className="th">Type</th>
              <th className="th text-right">Change</th>
              <th className="th text-right">Balance</th>
              <th className="th">Reference</th>
              <th className="th">By</th>
              <th className="th">Note</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((m) => (
              <tr key={m.id} className="border-t border-slate-100">
                <td className="td whitespace-nowrap">{fmtDateTime(m.created_at)}</td>
                <td className="td">
                  {m.product.name} <span className="font-mono text-[11px] text-slate-400">{m.product.sku}</span>
                </td>
                <td className="td"><Badge tone={TONE[m.reason]}>{m.reason}</Badge></td>
                <td className={`td text-right font-medium tabular-nums ${m.change < 0 ? "text-red-600" : "text-green-700"}`}>
                  {m.change > 0 ? `+${m.change}` : m.change}
                </td>
                <td className="td text-right tabular-nums">{m.balance_after}</td>
                <td className="td font-mono text-xs">
                  {m.reference}
                  {m.unit_cost && m.reason === "restock" && <div className="font-sans text-slate-400">@ {money(m.unit_cost)}</div>}
                </td>
                <td className="td">{m.user?.full_name ?? "—"}</td>
                <td className="td text-slate-500">{m.note}</td>
              </tr>
            ))}
            {rows.length === 0 && <Empty cols={8}>No stock movements in this period.</Empty>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
