"use client";

import { useEffect, useState } from "react";
import { Badge, Empty, ErrorText, PageHeader } from "@/components/ui";
import { api, daysAgo, errMsg, fmtDateTime, isoDate, money, type Shift } from "@/lib/api";

export default function ShiftsPage() {
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [start, setStart] = useState(daysAgo(6));
  const [end, setEnd] = useState(isoDate());
  const [error, setError] = useState("");

  useEffect(() => {
    api<Shift[]>(`/api/shifts?start=${start}&end=${end}&limit=500`).then(setShifts).catch((e) => setError(errMsg(e)));
  }, [start, end]);

  const closed = shifts.filter((s) => s.status === "closed");
  const netVariance = closed.reduce((t, s) => t + Number(s.counted_cash) - Number(s.expected_cash), 0);

  return (
    <div>
      <PageHeader title="Shifts & cash drawer">
        <input type="date" className="input w-40" value={start} onChange={(e) => setStart(e.target.value)} />
        <span className="text-sm">to</span>
        <input type="date" className="input w-40" value={end} onChange={(e) => setEnd(e.target.value)} />
      </PageHeader>
      <p className="mb-3 text-sm text-slate-600">
        {shifts.length} shifts · net drawer variance{" "}
        <strong className={netVariance < 0 ? "text-red-600" : netVariance > 0 ? "text-amber-700" : "text-green-700"}>
          {netVariance < 0 ? "−" : netVariance > 0 ? "+" : ""}
          {money(Math.abs(netVariance))}
        </strong>
      </p>
      <ErrorText error={error} />
      <div className="card overflow-x-auto p-0">
        <table className="w-full">
          <thead className="bg-slate-50">
            <tr>
              <th className="th">Cashier</th>
              <th className="th">Opened</th>
              <th className="th">Closed</th>
              <th className="th text-right">Sales</th>
              <th className="th text-right">Opening</th>
              <th className="th text-right">Cash</th>
              <th className="th text-right">Card</th>
              <th className="th text-right">Mobile</th>
              <th className="th text-right">Refunds</th>
              <th className="th text-right">Expected</th>
              <th className="th text-right">Counted</th>
              <th className="th text-right">Variance</th>
            </tr>
          </thead>
          <tbody>
            {shifts.map((s) => {
              const v = s.status === "closed" ? Number(s.counted_cash) - Number(s.expected_cash) : null;
              return (
                <tr key={s.id} className="border-t border-slate-100" title={s.notes ?? undefined}>
                  <td className="td">{s.user.full_name}</td>
                  <td className="td whitespace-nowrap">{fmtDateTime(s.opened_at)}</td>
                  <td className="td whitespace-nowrap">{s.closed_at ? fmtDateTime(s.closed_at) : <Badge tone="blue">open</Badge>}</td>
                  <td className="td text-right tabular-nums">{s.sales_count ?? 0}</td>
                  <td className="td text-right tabular-nums">{money(s.opening_cash)}</td>
                  <td className="td text-right tabular-nums">{money(s.cash_sales ?? 0)}</td>
                  <td className="td text-right tabular-nums">{money(s.card_sales ?? 0)}</td>
                  <td className="td text-right tabular-nums">{money(s.mobile_sales ?? 0)}</td>
                  <td className="td text-right tabular-nums">{money(s.cash_refunds ?? 0)}</td>
                  <td className="td text-right tabular-nums">{money(s.expected_cash ?? 0)}</td>
                  <td className="td text-right tabular-nums">{s.counted_cash ? money(s.counted_cash) : "—"}</td>
                  <td className={`td text-right font-medium tabular-nums ${v === null ? "" : v < 0 ? "text-red-600" : v > 0 ? "text-amber-700" : "text-green-700"}`}>
                    {v === null ? "—" : v === 0 ? "✓ balanced" : `${v < 0 ? "short " : "over "}${money(Math.abs(v))}`}
                  </td>
                </tr>
              );
            })}
            {shifts.length === 0 && <Empty cols={12}>No shifts in this period.</Empty>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
