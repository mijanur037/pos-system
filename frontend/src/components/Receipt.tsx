"use client";

import { useEffect } from "react";
import { useSettings } from "@/components/AppShell";
import { fmtDateTime, money, type Sale } from "@/lib/api";

export function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <div className={`flex justify-between gap-2 ${bold ? "text-base font-semibold" : ""}`}>
      <span>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}

export default function Receipt({ sale, onClose, closeLabel = "Close" }: { sale: Sale; onClose: () => void; closeLabel?: string }) {
  const s = useSettings();
  const taxPct = Number(s.tax_rate) * 100;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 print:static print:block print:bg-white" onMouseDown={onClose}>
      <div
        id="receipt"
        className="max-h-[92vh] w-80 overflow-auto rounded-lg bg-white p-6 font-mono text-xs shadow-lg print:max-h-none print:w-full print:p-0 print:shadow-none"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="text-center">
          <div className="text-sm font-bold">{s.store_name}</div>
          {s.address && <div>{s.address}</div>}
          {s.phone && <div>Tel: {s.phone}</div>}
        </div>
        <hr className="my-2 border-dashed border-slate-400" />
        <Row label="Invoice" value={sale.invoice_no} />
        <Row label="Date" value={fmtDateTime(sale.created_at)} />
        <Row label="Cashier" value={sale.cashier.full_name} />
        {sale.customer && <Row label="Customer" value={sale.customer.name} />}
        <hr className="my-2 border-dashed border-slate-400" />
        {sale.items.map((i) => (
          <div key={i.id} className="mb-1">
            <div>{i.product_name}</div>
            <Row label={`  ${i.quantity} × ${money(i.unit_price)}`} value={money(i.line_total)} />
          </div>
        ))}
        <hr className="my-2 border-dashed border-slate-400" />
        <Row label="Subtotal" value={money(sale.subtotal)} />
        {Number(sale.discount) > 0 && <Row label="Discount" value={`-${money(sale.discount)}`} />}
        {Number(sale.tax) > 0 && <Row label={`VAT${taxPct ? ` (${taxPct}%)` : ""}`} value={money(sale.tax)} />}
        <Row label="TOTAL" value={money(sale.total)} bold />
        <Row label={`Paid (${sale.payment_method})`} value={money(sale.paid_amount)} />
        {sale.payment_ref && <Row label="Ref" value={sale.payment_ref} />}
        {sale.payment_method === "cash" && <Row label="Change" value={money(sale.change_due)} />}
        {sale.customer && <Row label="Loyalty points" value={String(sale.customer.loyalty_points)} />}
        {sale.status !== "completed" && (
          <div className="mt-2 border border-red-600 py-1 text-center font-bold uppercase text-red-600">
            {sale.status}
            {sale.refund_reason && <div className="font-normal normal-case">{sale.refund_reason}</div>}
          </div>
        )}
        {s.receipt_footer && <div className="mt-3 text-center">{s.receipt_footer}</div>}
        <div className="mt-4 flex gap-2 font-sans print:hidden">
          <button className="btn-secondary flex-1" onClick={() => window.print()}>Print</button>
          <button className="btn-primary flex-1" onClick={onClose} autoFocus>{closeLabel}</button>
        </div>
      </div>
    </div>
  );
}
