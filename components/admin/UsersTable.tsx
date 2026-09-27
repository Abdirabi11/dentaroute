"use client";

import { useState, useTransition, type FormEvent, type ReactNode } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { createUser, deleteUser, setUserDoctor, updateUserPassword, type AdminUserSummary } from "@/app/actions/users";
import type { UserRole } from "@prisma/client";

const ROLE_STYLE: Record<string, string> = {
  ADMIN: "border-gold-400/60 bg-[#FBF4E4] text-[#7A5A1E]",
  AGENT: "border-slate-200 bg-slate-50 text-slate-500",
};

const FIELD_LABEL = "text-[10px] font-bold uppercase tracking-[.18em] text-slate-400";
const FIELD_INPUT =
  "mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-navy-800 shadow-sm transition focus:border-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-400/25";

function TrashIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 6h18" />
      <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
      <path d="M10 11v6" />
      <path d="M14 11v6" />
    </svg>
  );
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const t = useTranslations("Users");
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-900/60 p-4" onClick={onClose}>
      <div className="w-full max-w-md rounded-4xl bg-white p-7 shadow-lux" onClick={(e) => e.stopPropagation()}>
        <div className="mb-5 flex items-center justify-between">
          <h2 className="m-0 text-lg font-extrabold text-navy-800">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("table.closeModal")}
            className="text-slate-400 transition hover:text-slate-600"
          >
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function AddUserModal({ onClose }: { onClose: () => void }) {
  const t = useTranslations("Users");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<UserRole>("AGENT");
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[] | undefined>>({});
  const [isPending, startTransition] = useTransition();

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    startTransition(async () => {
      const result = await createUser({ name, email, password, role });
      if ("error" in result) {
        setError(result.error);
        setFieldErrors(result.fieldErrors ?? {});
        return;
      }
      onClose();
    });
  };

  return (
    <Modal title={t("addModal.title")} onClose={onClose}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div>
          <label className={FIELD_LABEL}>{t("addModal.fieldName")}</label>
          <input value={name} onChange={(e) => setName(e.target.value)} className={FIELD_INPUT} />
          {fieldErrors.name?.[0] ? <p className="mt-1 text-xs font-medium text-red-600">{fieldErrors.name[0]}</p> : null}
        </div>
        <div>
          <label className={FIELD_LABEL}>{t("addModal.fieldEmail")}</label>
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={FIELD_INPUT} />
          {fieldErrors.email?.[0] ? <p className="mt-1 text-xs font-medium text-red-600">{fieldErrors.email[0]}</p> : null}
        </div>
        <div>
          <label className={FIELD_LABEL}>{t("addModal.fieldPassword")}</label>
          <input
            type="password"
            required
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={FIELD_INPUT}
          />
          {fieldErrors.password?.[0] ? (
            <p className="mt-1 text-xs font-medium text-red-600">{fieldErrors.password[0]}</p>
          ) : null}
        </div>
        <div>
          <label className={FIELD_LABEL}>{t("addModal.fieldRole")}</label>
          <select value={role} onChange={(e) => setRole(e.target.value as UserRole)} className={FIELD_INPUT}>
            <option value="AGENT">{t("roles.AGENT")}</option>
            <option value="ADMIN">{t("roles.ADMIN")}</option>
          </select>
        </div>
        {error ? <p className="text-xs font-medium text-red-600">{error}</p> : null}
        <button
          type="submit"
          disabled={isPending}
          className="mt-2 rounded-full bg-navy-800 px-6 py-3 text-xs font-bold uppercase tracking-[.14em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300 disabled:opacity-50"
        >
          {isPending ? t("addModal.creatingButton") : t("addModal.createButton")}
        </button>
      </form>
    </Modal>
  );
}

function ChangePasswordModal({ userId, userLabel, onClose }: { userId: string; userLabel: string; onClose: () => void }) {
  const t = useTranslations("Users");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await updateUserPassword({ userId, newPassword: password });
      if ("error" in result) {
        setError(result.error);
        return;
      }
      onClose();
    });
  };

  return (
    <Modal title={t("passwordModal.title", { label: userLabel })} onClose={onClose}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div>
          <label className={FIELD_LABEL}>{t("passwordModal.fieldNewPassword")}</label>
          <input
            type="password"
            required
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={FIELD_INPUT}
          />
        </div>
        {error ? <p className="text-xs font-medium text-red-600">{error}</p> : null}
        <button
          type="submit"
          disabled={isPending}
          className="mt-2 rounded-full bg-navy-800 px-6 py-3 text-xs font-bold uppercase tracking-[.14em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300 disabled:opacity-50"
        >
          {isPending ? t("passwordModal.savingButton") : t("passwordModal.saveButton")}
        </button>
      </form>
    </Modal>
  );
}

// min-w: narrow screens scroll the table sideways instead of squashing columns.
const ROW_COLS = "grid-cols-[1fr_1fr_110px_130px_150px] min-w-[780px]";

interface UsersTableProps {
  users: AdminUserSummary[];
  currentUserId: string;
}

/**
 * `revalidatePath("/admin/users")` inside every action in app/actions/
 * users.ts is what makes this table refresh after a create/password-change/
 * delete — wrapping each call in `startTransition` lets Next.js's router
 * pick up the revalidated Server Component payload and flow fresh `users`
 * props back down here, no local state or manual refetch needed (the same
 * pattern already proven in components/history/DeleteTreatmentButton.tsx).
 */
export function UsersTable({ users, currentUserId }: UsersTableProps) {
  const t = useTranslations("Users");
  const format = useFormatter();
  const [showAddModal, setShowAddModal] = useState(false);
  const [passwordTarget, setPasswordTarget] = useState<AdminUserSummary | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const roleLabel: Record<string, string> = {
    ADMIN: t("roles.ADMIN"),
    AGENT: t("roles.AGENT"),
  };

  const toggleDoctor = (user: AdminUserSummary) => {
    setDeleteError(null);
    startTransition(async () => {
      const result = await setUserDoctor({ userId: user.id, isDoctor: !user.isDoctor });
      if ("error" in result) setDeleteError(result.error);
    });
  };

  const handleDelete = (user: AdminUserSummary) => {
    const confirmed = window.confirm(t("table.confirmDelete", { name: user.name || user.email || "user" }));
    if (!confirmed) return;
    setDeleteError(null);
    startTransition(async () => {
      const result = await deleteUser({ userId: user.id });
      if ("error" in result) {
        setDeleteError(result.error);
      }
    });
  };

  return (
    <div>
      <div className="mb-5 flex items-center justify-between">
        <span className="text-sm text-slate-500">{t("table.rowCount", { count: users.length })}</span>
        <button
          type="button"
          onClick={() => setShowAddModal(true)}
          className="rounded-full bg-navy-800 px-5 py-2.5 text-xs font-bold uppercase tracking-[.14em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300"
        >
          {t("table.addButton")}
        </button>
      </div>

      {deleteError ? <p className="mb-3 text-xs font-medium text-red-600">{deleteError}</p> : null}

      <div className="overflow-x-auto rounded-4xl bg-white shadow-card">
        <div className={`grid ${ROW_COLS} gap-4 border-b-2 border-navy-800 px-6 py-4 sm:px-8`}>
          <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">{t("table.columnName")}</span>
          <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">{t("table.columnEmail")}</span>
          <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">{t("table.columnRole")}</span>
          <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">{t("table.columnJoined")}</span>
          <span className="text-right text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">{t("table.columnActions")}</span>
        </div>
        <ul>
          {users.map((user, i) => {
            const isSelf = user.id === currentUserId;
            return (
              <li
                key={user.id}
                className={`grid ${ROW_COLS} items-center gap-4 px-6 py-4 sm:px-8 ${
                  i % 2 === 1 ? "bg-[#FAFCFE]" : ""
                } ${i < users.length - 1 ? "border-b border-slate-100" : ""}`}
              >
                <span className="truncate text-sm font-bold text-navy-800">
                  {user.name || "—"}
                  {isSelf ? <span className="ml-2 text-[10px] font-semibold text-slate-400">{t("table.youTag")}</span> : null}
                </span>
                <span className="truncate text-sm text-slate-500">{user.email}</span>
                <span className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`inline-flex w-fit items-center rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-[.1em] ${
                      ROLE_STYLE[user.role] ?? ROLE_STYLE.AGENT
                    }`}
                  >
                    {roleLabel[user.role] ?? user.role}
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={user.isDoctor}
                    onClick={() => toggleDoctor(user)}
                    disabled={isPending}
                    title={t("table.doctorTooltip")}
                    className={`inline-flex w-fit items-center rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-[.1em] transition disabled:opacity-50 ${
                      user.isDoctor ? "border-indigo-200 bg-indigo-50 text-indigo-700" : "border-dashed border-slate-300 text-slate-400 hover:border-slate-400"
                    }`}
                  >
                    {user.isDoctor ? t("table.doctorOn") : t("table.doctorOff")}
                  </button>
                </span>
                <span className="text-[13px] font-semibold text-slate-500 tabular-nums">
                  {format.dateTime(new Date(user.createdAt), { day: "numeric", month: "short", year: "numeric" })}
                </span>
                <span className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setPasswordTarget(user)}
                    className="rounded-full border border-navy-800/20 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[.1em] text-navy-800 transition hover:bg-navy-50"
                  >
                    {t("table.passwordButton")}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(user)}
                    disabled={isPending || isSelf}
                    title={isSelf ? t("table.cannotDeleteSelf") : t("table.deleteTooltip")}
                    className="inline-flex items-center justify-center rounded-full border border-red-200 p-2 text-red-500 transition hover:border-red-300 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <TrashIcon />
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
      </div>

      {showAddModal ? <AddUserModal onClose={() => setShowAddModal(false)} /> : null}
      {passwordTarget ? (
        <ChangePasswordModal
          userId={passwordTarget.id}
          userLabel={passwordTarget.name || passwordTarget.email || "user"}
          onClose={() => setPasswordTarget(null)}
        />
      ) : null}
    </div>
  );
}
