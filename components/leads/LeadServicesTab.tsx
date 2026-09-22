"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { addLeadServiceLink, removeLeadServiceLink, type LeadDetailDto } from "@/app/actions/leads";

interface Option {
  id: string;
  label: string;
}

export function LeadServicesTab({ lead, activeServices }: { lead: LeadDetailDto; activeServices: Option[] }) {
  const t = useTranslations("Leads.servicesTab");
  const [error, setError] = useState<string | null>(null);
  const [selectedToAdd, setSelectedToAdd] = useState("");
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [isAdding, startAddTransition] = useTransition();

  const attachedIds = new Set(lead.services.map((link) => link.serviceId));
  const availableToAdd = activeServices.filter((service) => !attachedIds.has(service.id));

  const handleAdd = () => {
    if (!selectedToAdd) return;
    setError(null);
    startAddTransition(async () => {
      const result = await addLeadServiceLink({ id: lead.id, serviceId: selectedToAdd });
      if ("error" in result) {
        setError(result.error);
        return;
      }
      setSelectedToAdd("");
    });
  };

  const handleRemove = (serviceId: string) => {
    setError(null);
    setRemovingId(serviceId);
    void removeLeadServiceLink({ id: lead.id, serviceId }).then((result) => {
      setRemovingId(null);
      if ("error" in result) setError(result.error);
    });
  };

  return (
    <div className="flex flex-col gap-5 rounded-3xl bg-white p-6 shadow-card">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex-1">
          <label htmlFor="addService" className="text-[10px] font-bold uppercase tracking-[.14em] text-slate-400">
            {t("addService")}
          </label>
          <select
            id="addService"
            value={selectedToAdd}
            onChange={(e) => setSelectedToAdd(e.target.value)}
            disabled={isAdding}
            className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-navy-800 shadow-sm transition focus:border-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-400/25 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <option value="">{availableToAdd.length === 0 ? t("allAttached") : t("selectService")}</option>
            {availableToAdd.map((service) => (
              <option key={service.id} value={service.id}>
                {service.label}
              </option>
            ))}
          </select>
        </div>
        <button
          type="button"
          onClick={handleAdd}
          disabled={!selectedToAdd || isAdding}
          className="rounded-full bg-navy-800 px-5 py-2.5 text-xs font-bold uppercase tracking-[.14em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isAdding ? t("adding") : t("add")}
        </button>
      </div>

      {error ? <p className="text-xs font-medium text-red-600">{error}</p> : null}

      {lead.services.length === 0 ? (
        <p className="text-sm text-slate-400">{t("noServices")}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {lead.services.map((link) => (
            <li key={link.serviceId} className="flex items-center justify-between rounded-lg border border-slate-200 px-4 py-2.5">
              <span className="text-sm font-semibold text-navy-800">{link.nameEn}</span>
              <button
                type="button"
                onClick={() => handleRemove(link.serviceId)}
                disabled={removingId === link.serviceId}
                className="rounded-full border border-red-200 px-3 py-1 text-[11px] font-bold uppercase tracking-[.1em] text-red-500 transition hover:border-red-300 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {t("remove")}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
