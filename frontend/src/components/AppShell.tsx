"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { Field, Modal } from "@/components/ui";
import { api, auth, errMsg, setCurrencySymbol, type Role, type StoreSettings, type User } from "@/lib/api";

type Session = { user: User; settings: StoreSettings; reloadSettings: () => Promise<void> };
const SessionContext = createContext<Session | null>(null);

export const useSession = () => {
  const s = useContext(SessionContext);
  if (!s) throw new Error("useSession must be used inside AppShell");
  return s;
};
export const useUser = () => useSession().user;
export const useSettings = () => useSession().settings;
export const isManager = (u: User) => u.role === "admin" || u.role === "manager";

const NAV: { href: string; label: string; roles: Role[] }[] = [
  { href: "/pos", label: "Register", roles: ["admin", "manager", "cashier"] },
  { href: "/dashboard", label: "Dashboard", roles: ["admin", "manager", "cashier"] },
  { href: "/sales", label: "Sales", roles: ["admin", "manager", "cashier"] },
  { href: "/customers", label: "Customers", roles: ["admin", "manager", "cashier"] },
  { href: "/products", label: "Products", roles: ["admin", "manager", "cashier"] },
  { href: "/inventory", label: "Inventory", roles: ["admin", "manager"] },
  { href: "/shifts", label: "Shifts", roles: ["admin", "manager", "cashier"] },
  { href: "/reports", label: "Reports", roles: ["admin", "manager"] },
  { href: "/users", label: "Users", roles: ["admin"] },
  { href: "/settings", label: "Settings", roles: ["admin"] },
];

export default function AppShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<User | null>(null);
  const [settings, setSettings] = useState<StoreSettings | null>(null);
  const [pwOpen, setPwOpen] = useState(false);

  const applySettings = useCallback((s: StoreSettings) => {
    setCurrencySymbol(s.currency_symbol);
    setSettings(s);
  }, []);
  const reloadSettings = useCallback(
    () => api<StoreSettings>("/api/settings").then(applySettings),
    [applySettings],
  );

  useEffect(() => {
    if (!auth.get()) {
      router.replace("/login");
      return;
    }
    Promise.all([api<User>("/api/auth/me"), api<StoreSettings>("/api/settings")])
      .then(([u, s]) => {
        applySettings(s);
        setUser(u);
      })
      .catch(() => router.replace("/login"));
  }, [router, applySettings]);

  if (!user || !settings) {
    return <div className="flex flex-1 items-center justify-center text-slate-500">Loading…</div>;
  }

  const nav = NAV.filter((n) => n.roles.includes(user.role));
  const allowed = nav.some((n) => pathname.startsWith(n.href));

  return (
    <SessionContext.Provider value={{ user, settings, reloadSettings }}>
      <div className="flex min-h-screen print:block">
        <aside className="flex w-52 shrink-0 flex-col bg-slate-900 text-slate-200 print:hidden">
          <div className="px-5 py-5">
            <div className="truncate text-lg font-semibold text-white" title={settings.store_name}>
              {settings.store_name}
            </div>
            <div className="text-xs text-slate-400">Point of Sale</div>
          </div>
          <nav className="flex flex-col gap-0.5 px-2">
            {nav.map((n) => (
              <Link
                key={n.href}
                href={n.href}
                className={`rounded-md px-3 py-2 text-sm ${
                  pathname.startsWith(n.href) ? "bg-slate-700 text-white" : "hover:bg-slate-800"
                }`}
              >
                {n.label}
              </Link>
            ))}
          </nav>
          <div className="mt-auto border-t border-slate-700 px-5 py-4 text-sm">
            <div className="font-medium text-white">{user.full_name}</div>
            <div className="text-xs capitalize text-slate-400">{user.role}</div>
            <div className="mt-3 flex gap-3 text-xs text-slate-400">
              <button className="hover:text-white" onClick={() => setPwOpen(true)}>
                Change password
              </button>
              <button
                className="hover:text-white"
                onClick={() => {
                  auth.clear();
                  router.replace("/login");
                }}
              >
                Sign out
              </button>
            </div>
          </div>
        </aside>
        <main className="min-w-0 flex-1 overflow-auto bg-slate-50 p-6 print:bg-white print:p-0">
          {allowed ? children : <p className="text-slate-600">You don&apos;t have access to this page.</p>}
        </main>
      </div>
      {pwOpen && <ChangePassword onClose={() => setPwOpen(false)} />}
    </SessionContext.Provider>
  );
}

function ChangePassword({ onClose }: { onClose: () => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (next !== confirm) return setError("New passwords don't match");
    try {
      await api("/api/auth/change-password", {
        method: "POST",
        body: JSON.stringify({ current_password: current, new_password: next }),
      });
      setDone(true);
    } catch (err) {
      setError(errMsg(err));
    }
  }

  return (
    <Modal title="Change password" onClose={onClose} width="w-96">
      {done ? (
        <div className="space-y-4">
          <p className="text-sm text-green-700">Password changed.</p>
          <button className="btn-primary w-full" onClick={onClose}>Close</button>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-3">
          <Field label="Current password">
            <input className="input" type="password" value={current} onChange={(e) => setCurrent(e.target.value)} required autoFocus />
          </Field>
          <Field label="New password" hint="At least 8 characters">
            <input className="input" type="password" minLength={8} value={next} onChange={(e) => setNext(e.target.value)} required />
          </Field>
          <Field label="Confirm new password">
            <input className="input" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
          </Field>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <button className="btn-primary w-full">Update password</button>
        </form>
      )}
    </Modal>
  );
}
