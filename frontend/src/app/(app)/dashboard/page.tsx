"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { isManager, useUser } from "@/components/AppShell";
import BarChart from "@/components/BarChart";
import { PageHeader, Stat } from "@/components/ui";
import { api, errMsg, money, type DashboardStats, type Product } from "@/lib/api";

export default function DashboardPage() {
  const user = useUser();
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [lowStock, setLowStock] = useState<Product[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    api<DashboardStats>("/api/reports/dashboard").then(setStats).catch((e) => setError(errMsg(e)));
    api<Product[]>("/api/products?low_stock=true&limit=8").then(setLowStock).catch(() => {});
  }, []);

  if (error) return <p className="text-red-600">{error}</p>;
  if (!stats) return <p className="text-slate-500">Loading…</p>;

  const week = stats.last_7_days.reduce((s, d) => s + Number(d.revenue), 0);
  const weekSales = stats.last_7_days.reduce((s, d) => s + d.sales_count, 0);

  return (
    <div className="space-y-5">
      <PageHeader title="Dashboard" />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Today's revenue" value={money(stats.today_revenue)} sub={`${stats.today_sales} sales`} />
        <Stat label="Last 7 days" value={money(week)} sub={`${weekSales} sales`} />
        <Stat label="Active products" value={String(stats.product_count)} />
        <Stat label="Low stock items" value={String(stats.low_stock_count)} tone={stats.low_stock_count ? "warn" : undefined} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <div className="card">
          <BarChart
            title="Revenue, last 7 days"
            format={(v) => money(v)}
            data={stats.last_7_days.map((d) => {
              const label = new Date(d.date + "T00:00:00").toLocaleDateString(undefined, { weekday: "short", day: "numeric" });
              return { label, value: Number(d.revenue), tooltip: `${label}: ${money(d.revenue)} · ${d.sales_count} sales` };
            })}
          />
        </div>
        <div className="card">
          <h2 className="mb-3 font-semibold">Top products (7 days)</h2>
          {stats.top_products.length === 0 && <p className="text-sm text-slate-500">No sales yet.</p>}
          <ol className="space-y-2 text-sm">
            {stats.top_products.map((p, i) => (
              <li key={p.product_name} className="flex gap-2">
                <span className="w-4 text-slate-400">{i + 1}</span>
                <span className="flex-1 truncate">{p.product_name}</span>
                <span className="tabular-nums text-slate-500">{p.quantity} sold</span>
              </li>
            ))}
          </ol>
        </div>
      </div>

      {lowStock.length > 0 && (
        <div className="card">
          <div className="mb-3 flex items-center">
            <h2 className="font-semibold">Needs restocking</h2>
            {isManager(user) && (
              <Link href="/products?low_stock=1" className="ml-auto text-sm text-blue-600 hover:underline">
                View all
              </Link>
            )}
          </div>
          <table className="w-full">
            <tbody>
              {lowStock.map((p) => (
                <tr key={p.id} className="border-t border-slate-100">
                  <td className="td">{p.name}</td>
                  <td className="td text-slate-500">{p.category?.name}</td>
                  <td className="td text-right font-medium tabular-nums text-amber-700">
                    {p.stock_qty} {p.unit}
                  </td>
                  <td className="td text-right text-xs text-slate-500">alert at {p.low_stock_threshold}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
