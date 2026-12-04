"use client";

import { useEffect, useState } from "react";
import { useUser } from "@/components/AppShell";
import { Badge, ErrorText, Field, Modal, PageHeader } from "@/components/ui";
import { api, errMsg, fmtDateTime, type Role, type User } from "@/lib/api";

type Form = { id?: number; username: string; full_name: string; email: string; role: Role; password: string };

const ROLE_HELP: Record<Role, string> = {
  cashier: "Sell, look up sales and customers",
  manager: "Also manage products & stock, refunds, reports",
  admin: "Everything, including users and store settings",
};

export default function UsersPage() {
  const me = useUser();
  const [users, setUsers] = useState<User[]>([]);
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    api<User[]>("/api/users").then(setUsers).catch((e) => setError(errMsg(e)));
  }, [reloadKey]);

  async function toggle(u: User) {
    setError("");
    try {
      await api(`/api/users/${u.id}`, { method: "PATCH", body: JSON.stringify({ is_active: !u.is_active }) });
      setReloadKey((k) => k + 1);
    } catch (e) {
      setError(errMsg(e));
    }
  }

  return (
    <div>
      <PageHeader title="Users">
        <button className="btn-primary" onClick={() => setForm({ username: "", full_name: "", email: "", role: "cashier", password: "" })}>+ User</button>
      </PageHeader>
      <ErrorText error={error} />
      <div className="card overflow-x-auto p-0">
        <table className="w-full">
          <thead className="bg-slate-50">
            <tr>
              <th className="th">Name</th>
              <th className="th">Username</th>
              <th className="th">Role</th>
              <th className="th">Last login</th>
              <th className="th">Status</th>
              <th className="th" />
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className="border-t border-slate-100">
                <td className="td font-medium">
                  {u.full_name} {u.id === me.id && <span className="text-xs text-slate-400">(you)</span>}
                </td>
                <td className="td font-mono text-xs">{u.username}</td>
                <td className="td"><Badge tone={u.role === "admin" ? "blue" : u.role === "manager" ? "amber" : "gray"}>{u.role}</Badge></td>
                <td className="td text-slate-500">{u.last_login_at ? fmtDateTime(u.last_login_at) : "Never"}</td>
                <td className="td">{u.is_active ? <Badge tone="green">active</Badge> : <Badge tone="red">disabled</Badge>}</td>
                <td className="td whitespace-nowrap text-right">
                  <button
                    className="mr-3 text-blue-600 hover:underline"
                    onClick={() => setForm({ id: u.id, username: u.username, full_name: u.full_name, email: u.email ?? "", role: u.role, password: "" })}
                  >
                    Edit
                  </button>
                  {u.id !== me.id && (
                    <button className="text-slate-500 hover:underline" onClick={() => toggle(u)}>
                      {u.is_active ? "Disable" : "Enable"}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {form && <UserForm initial={form} onClose={() => setForm(null)} onSaved={() => { setForm(null); setReloadKey((k) => k + 1); }} />}
    </div>
  );
}

function UserForm({ initial, onClose, onSaved }: { initial: Form; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState(initial);
  const [error, setError] = useState("");
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    try {
      if (f.id) {
        const body: Record<string, unknown> = { full_name: f.full_name, email: f.email || null, role: f.role };
        if (f.password) body.password = f.password;
        await api(`/api/users/${f.id}`, { method: "PATCH", body: JSON.stringify(body) });
      } else {
        await api("/api/users", {
          method: "POST",
          body: JSON.stringify({ username: f.username, full_name: f.full_name, email: f.email || null, role: f.role, password: f.password }),
        });
      }
      onSaved();
    } catch (err) {
      setError(errMsg(err));
    }
  }

  return (
    <Modal title={f.id ? `Edit ${initial.full_name}` : "New user"} onClose={onClose}>
      <form onSubmit={save} className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Full name"><input className="input" value={f.full_name} onChange={set("full_name")} required autoFocus /></Field>
          <Field label="Username" hint="Letters, numbers, . _ -">
            <input className="input" value={f.username} onChange={set("username")} required disabled={!!f.id} pattern="[A-Za-z0-9_.\-]{3,50}" />
          </Field>
        </div>
        <Field label="Email (optional)"><input className="input" type="email" value={f.email} onChange={set("email")} /></Field>
        <Field label="Role" hint={ROLE_HELP[f.role]}>
          <select className="input" value={f.role} onChange={set("role")}>
            <option value="cashier">Cashier</option>
            <option value="manager">Manager</option>
            <option value="admin">Admin</option>
          </select>
        </Field>
        <Field label={f.id ? "Reset password (leave blank to keep)" : "Password"} hint="At least 8 characters">
          <input className="input" type="password" minLength={8} value={f.password} onChange={set("password")} required={!f.id} autoComplete="new-password" />
        </Field>
        <ErrorText error={error} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-primary">Save</button>
        </div>
      </form>
    </Modal>
  );
}
