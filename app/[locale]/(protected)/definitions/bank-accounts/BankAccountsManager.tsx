"use client";

import { useState, useTransition, type FormEvent, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { BankAccount } from "@prisma/client";
import { archiveBankAccount, createBankAccount, updateBankAccount } from "@/app/actions/bank-accounts";

const FIELD_LABEL = "text-[10px] font-bold uppercase tracking-[.18em] text-slate-400";
const FIELD_INPUT =
  "mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-navy-800 shadow-sm transition focus:border-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-400/25";
const FIELD_ERROR = "mt-1 text-xs font-medium text-red-600";
const BUTTON_PRIMARY =
  "mt-2 rounded-full bg-navy-800 px-6 py-3 text-xs font-bold uppercase tracking-[.14em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300 disabled:cursor-not-allowed disabled:opacity-50";

// min-w: narrow screens scroll the table sideways instead of squashing columns.
const ROW_COLS = "grid-cols-[1fr_1fr_1fr_1fr_90px_140px] min-w-[900px]";

interface BankAccountFormValues {
  label: string;
  bankName: string;
  accountHolder: string;
  iban: string;
  swift: string;
  currency: string;
}

const EMPTY_FORM: BankAccountFormValues = { label: "", bankName: "", accountHolder: "", iban: "", swift: "", currency: "" };

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const t = useTranslations("Definitions");
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-900/60 p-4" onClick={onClose}>
      <div className="w-full max-w-lg rounded-4xl bg-white p-7 shadow-lux" onClick={(e) => e.stopPropagation()}>
        <div className="mb-5 flex items-center justify-between">
          <h2 className="m-0 text-lg font-extrabold text-navy-800">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("bankAccounts.closeModal")}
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

function BankAccountModal({ account, onClose }: { account?: BankAccount; onClose: () => void }) {
  const t = useTranslations("Definitions");
  const [values, setValues] = useState<BankAccountFormValues>(
    account
      ? {
          label: account.label,
          bankName: account.bankName,
          accountHolder: account.accountHolder,
          iban: account.iban,
          swift: account.swift ?? "",
          currency: account.currency,
        }
      : EMPTY_FORM,
  );
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[] | undefined>>({});
  const [isPending, startTransition] = useTransition();

  const setField = (key: keyof BankAccountFormValues) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setValues((v) => ({ ...v, [key]: e.target.value }));

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    startTransition(async () => {
      const swift = values.swift.trim() || undefined;
      const result = account
        ? await updateBankAccount({ id: account.id, ...values, swift })
        : await createBankAccount({ ...values, swift });
      if ("error" in result) {
        setError(result.error);
        setFieldErrors(result.fieldErrors ?? {});
        return;
      }
      onClose();
    });
  };

  return (
    <Modal title={account ? t("bankAccounts.modalTitleEdit", { label: account.label }) : t("bankAccounts.modalTitleAdd")} onClose={onClose}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div>
          <label className={FIELD_LABEL}>{t("bankAccounts.fieldLabel")}</label>
          <input
            value={values.label}
            onChange={setField("label")}
            placeholder={t("bankAccounts.placeholderLabel")}
            required
            className={FIELD_INPUT}
          />
          {fieldErrors.label?.[0] ? <p className={FIELD_ERROR}>{fieldErrors.label[0]}</p> : null}
        </div>
        <div>
          <label className={FIELD_LABEL}>{t("bankAccounts.fieldBankName")}</label>
          <input value={values.bankName} onChange={setField("bankName")} required className={FIELD_INPUT} />
          {fieldErrors.bankName?.[0] ? <p className={FIELD_ERROR}>{fieldErrors.bankName[0]}</p> : null}
        </div>
        <div>
          <label className={FIELD_LABEL}>{t("bankAccounts.fieldAccountHolder")}</label>
          <input value={values.accountHolder} onChange={setField("accountHolder")} required className={FIELD_INPUT} />
          {fieldErrors.accountHolder?.[0] ? <p className={FIELD_ERROR}>{fieldErrors.accountHolder[0]}</p> : null}
        </div>
        <div>
          <label className={FIELD_LABEL}>{t("bankAccounts.fieldIban")}</label>
          <input
            value={values.iban}
            onChange={setField("iban")}
            placeholder={t("bankAccounts.placeholderIban")}
            required
            className={FIELD_INPUT}
          />
          {fieldErrors.iban?.[0] ? <p className={FIELD_ERROR}>{fieldErrors.iban[0]}</p> : null}
        </div>
        <div>
          <label className={FIELD_LABEL}>{t("bankAccounts.fieldSwift")}</label>
          <input value={values.swift} onChange={setField("swift")} className={FIELD_INPUT} />
        </div>
        <div>
          <label className={FIELD_LABEL}>{t("bankAccounts.fieldCurrency")}</label>
          <input
            value={values.currency}
            onChange={setField("currency")}
            placeholder={t("bankAccounts.placeholderCurrency")}
            required
            className={FIELD_INPUT}
          />
          {fieldErrors.currency?.[0] ? <p className={FIELD_ERROR}>{fieldErrors.currency[0]}</p> : null}
        </div>
        {error ? <p className={FIELD_ERROR}>{error}</p> : null}
        <button type="submit" disabled={isPending} className={BUTTON_PRIMARY}>
          {isPending ? t("bankAccounts.savingButton") : account ? t("bankAccounts.saveChangesButton") : t("bankAccounts.addSubmitButton")}
        </button>
      </form>
    </Modal>
  );
}

export function BankAccountsManager({ data }: { data: BankAccount[] }) {
  const t = useTranslations("Definitions");
  const [showAddModal, setShowAddModal] = useState(false);
  const [editTarget, setEditTarget] = useState<BankAccount | null>(null);
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const [archivingId, setArchivingId] = useState<string | null>(null);

  const handleArchive = (account: BankAccount) => {
    const confirmed = window.confirm(t("bankAccounts.confirmArchive", { label: account.label }));
    if (!confirmed) return;
    setArchiveError(null);
    setArchivingId(account.id);
    void archiveBankAccount({ id: account.id }).then((result) => {
      setArchivingId(null);
      if ("error" in result) setArchiveError(result.error);
    });
  };

  return (
    <div>
      <div className="mb-5 flex items-center justify-between">
        <span className="text-sm text-slate-500">{t("table.rowCount", { count: data.length, title: t("titles.bankAccount") })}</span>
        <button
          type="button"
          onClick={() => setShowAddModal(true)}
          className="rounded-full bg-navy-800 px-5 py-2.5 text-xs font-bold uppercase tracking-[.14em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300"
        >
          {t("bankAccounts.addButton")}
        </button>
      </div>

      {archiveError ? <p className="mb-3 text-xs font-medium text-red-600">{archiveError}</p> : null}

      <div className="overflow-x-auto rounded-4xl bg-white shadow-card">
        <div className={`grid ${ROW_COLS} gap-4 border-b-2 border-navy-800 px-6 py-4 sm:px-8`}>
          <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">{t("bankAccounts.fieldLabel")}</span>
          <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">{t("bankAccounts.columnBank")}</span>
          <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">{t("bankAccounts.fieldAccountHolder")}</span>
          <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">{t("bankAccounts.fieldIban")}</span>
          <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">{t("bankAccounts.fieldCurrency")}</span>
          <span className="text-right text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">{t("table.columnActions")}</span>
        </div>

        {data.length === 0 ? (
          <p className="px-6 py-8 text-center text-sm text-slate-400 sm:px-8">{t("bankAccounts.emptyState")}</p>
        ) : (
          <ul>
            {data.map((account, i) => (
              <li
                key={account.id}
                className={`grid ${ROW_COLS} items-center gap-4 px-6 py-4 sm:px-8 ${i % 2 === 1 ? "bg-[#FAFCFE]" : ""} ${
                  i < data.length - 1 ? "border-b border-slate-100" : ""
                }`}
              >
                <span className="truncate text-sm font-bold text-navy-800">{account.label}</span>
                <span className="truncate text-[13px] font-semibold text-slate-500">{account.bankName}</span>
                <span className="truncate text-[13px] font-semibold text-slate-500">{account.accountHolder}</span>
                <span className="truncate text-[13px] font-semibold text-slate-500 tabular-nums">{account.iban}</span>
                <span className="text-[13px] font-semibold text-slate-500">{account.currency}</span>
                <span className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditTarget(account)}
                    className="rounded-full border border-navy-800/20 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[.1em] text-navy-800 transition hover:bg-navy-50"
                  >
                    {t("table.editAction")}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleArchive(account)}
                    disabled={archivingId === account.id}
                    className="rounded-full border border-red-200 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[.1em] text-red-500 transition hover:border-red-300 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {t("table.archiveAction")}
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {showAddModal ? <BankAccountModal onClose={() => setShowAddModal(false)} /> : null}
      {editTarget ? <BankAccountModal account={editTarget} onClose={() => setEditTarget(null)} /> : null}
    </div>
  );
}
