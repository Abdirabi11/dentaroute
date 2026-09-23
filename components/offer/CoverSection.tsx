"use client";

import { useFormatter } from "next-intl";
import { useOfferStore } from "@/lib/store/offer-store";

const CLINIC_NAME = "EUROPE DENTAL CLINIC";

function Diamond() {
  return (
    <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#D9BE84" strokeWidth="1.5" strokeLinejoin="round">
      <path d="M12 3 4 9l8 12 8-12-8-6Z" />
      <path d="M4 9h16" />
      <path d="M12 3 9 9l3 12 3-12-3-6" />
    </svg>
  );
}

/**
 * Full-bleed hero, one viewport tall, ahead of the editable document body.
 * @react-pdf has no gradient support, so this look is web-only — the PDF
 * cover (lib/pdf/OfferDocument.tsx) uses solid navy + a gold rule instead.
 */
export function CoverSection() {
  const format = useFormatter();
  const patient = useOfferStore((s) => s.patient);
  const agentName = useOfferStore((s) => s.agentName);
  const doctorName = useOfferStore((s) => s.doctorName);
  const patientName = `${patient.firstName} ${patient.lastName}`.trim() || "Valued Patient";
  const trimmedDoctorName = doctorName.trim();
  // `doctorName` may already come prefixed with "Dr." from settings —
  // avoid rendering "for Dr. Dr. Nilgun".
  const docPrefix = trimmedDoctorName.startsWith("Dr.") ? "" : "Dr. ";
  const preparedByName = trimmedDoctorName ? `for ${docPrefix}${trimmedDoctorName}` : "";
  const generatedDate = format.dateTime(new Date(), {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  return (
    <section className="relative flex min-h-screen w-full flex-col overflow-hidden bg-navy-900">
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_60%_35%,#1B3B63,#071427)]" />
      <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(7,20,39,.86)_0%,rgba(11,31,58,.62)_34%,rgba(11,31,58,.72)_66%,rgba(7,20,39,.95)_100%)]" />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_70%_55%_at_78%_22%,rgba(200,169,106,.20),transparent_70%)]" />
      <div className="absolute inset-x-0 bottom-0 h-32 bg-[linear-gradient(180deg,transparent,rgba(238,242,247,.9))]" />

      <div className="relative mx-auto flex w-full max-w-[1080px] flex-1 flex-col justify-between gap-12 px-6 pb-22 pt-14">
        <div className="flex flex-wrap items-center justify-between gap-6">
          <div className="flex items-center gap-5">
            <div className="flex h-[78px] w-[78px] items-center justify-center rounded-[24px] border border-gold-400/45 bg-[linear-gradient(160deg,rgba(200,169,106,.22),rgba(200,169,106,.04))]">
              <Diamond />
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="text-[22px] font-extrabold uppercase tracking-[.2em] text-white">{CLINIC_NAME}</span>
              <span className="text-[10px] font-semibold uppercase tracking-[.42em] text-gold-300/90">
                EUROPE DENTAL CLINIC
              </span>
            </div>
          </div>
          <span className="inline-flex items-center gap-2.5 rounded-full border border-white/15 bg-white/[.08] px-4 py-2 backdrop-blur-sm">
            <span className="h-1.5 w-1.5 rounded-full bg-gold-300" />
            <span className="text-[10.5px] font-bold uppercase tracking-[.2em] text-white/85">Confidential</span>
          </span>
        </div>

        <div className="flex max-w-[760px] flex-col gap-7">
          <div className="flex items-center gap-3.5">
            <span className="h-0.5 w-14 bg-[linear-gradient(90deg,#C8A96A,transparent)]" />
            {/* `caseId` is generated client-side, after this section's first
             * render (see lib/store/offer-store.ts's hydration note) — it's
             * briefly empty on a genuinely new offer, hence the fallback.
             * `suppressHydrationWarning` is defensive only: the store's
             * initial/reset state is now a deterministic "", so server and
             * client should already agree on first render. */}
            <span
              className="whitespace-nowrap text-[11.5px] font-bold uppercase tracking-[.26em] text-gold-300"
              suppressHydrationWarning
            >
              {patient.caseId ? `Case ${patient.caseId}` : "Generating…"}
            </span>
          </div>
          <h1 className="m-0 text-[clamp(44px,6.4vw,84px)] font-black leading-[.96] tracking-[-.03em] text-white [text-wrap:balance]">
            Personalised
            <br />
            Treatment Proposal
          </h1>
          <dl className="flex flex-wrap items-end gap-11 pt-2.5">
            <div className="flex flex-col gap-2.5">
              <dt className="text-[10.5px] font-bold uppercase tracking-[.24em] text-white/50">Prepared for</dt>
              <dd className="m-0 text-[clamp(30px,3.4vw,44px)] font-light leading-tight tracking-[-.02em] text-white">
                {patientName}
              </dd>
            </div>
            <div className="flex flex-col gap-2.5">
              <dt className="text-[10.5px] font-bold uppercase tracking-[.24em] text-white/50">Generated</dt>
              <dd className="m-0 text-[19px] font-semibold tabular-nums text-white/90">{generatedDate}</dd>
            </div>
          </dl>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-5 border-t border-white/15 pt-6">
          <div className="flex items-center gap-4">
            <div className="flex h-13 w-13 items-center justify-center rounded-full border border-white/25 bg-white/[.09] text-[15px] font-bold tracking-[.06em] text-white/80">
              {initials(doctorName || agentName)}
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-[10.5px] font-bold uppercase tracking-[.22em] text-white/50">Prepared by</span>
              <span className="text-[15.5px] font-bold text-white">
                {agentName} {preparedByName ? <span className="font-medium text-white/70">{preparedByName}</span> : null}
              </span>
            </div>
          </div>
          <div className="flex flex-col gap-1 text-right">
            <span className="text-[10.5px] font-bold uppercase tracking-[.22em] text-white/50">Validity</span>
            <span className="text-[15.5px] font-bold text-white">30 days from issue</span>
          </div>
        </div>
      </div>
    </section>
  );
}

function initials(name: string) {
  return name
    .replace(/^(Mr|Mrs|Ms|Dr|Miss)\.?\s+/i, "")
    .replace(/,.*$/, "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join("");
}
