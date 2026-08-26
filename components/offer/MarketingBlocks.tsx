import { BEFORE_AFTER_CASES, HOTEL_IMAGES, inclusions } from "@/lib/marketing-content";

/** Swap for <Image src={...} /> once real case-photo assets exist. */
function Placeholder({ label, className = "" }: { label: string; className?: string }) {
  return (
    <div
      className={`flex items-center justify-center rounded-3xl border border-dashed border-slate-300 bg-slate-100 text-[11px] font-semibold uppercase tracking-[.14em] text-slate-400 ${className}`}
    >
      {label}
    </div>
  );
}

export function BeforeAfterGallery() {
  return (
    <section className="rounded-4xl bg-white p-6 shadow-card sm:p-11">
      <div className="mb-8 flex flex-col items-center gap-2 text-center">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">Case Gallery</span>
        <h2 className="m-0 text-[34px] font-black uppercase tracking-[-.02em] text-navy-800">Before &amp; After</h2>
      </div>
      <div className="flex flex-col gap-8">
        {BEFORE_AFTER_CASES.map((c) => (
          <article key={c.title} className="rounded-[28px] border border-slate-200 bg-[#FBFCFE] p-6 sm:p-8">
            <div className="mb-5 flex flex-col gap-1.5">
              <h3 className="m-0 text-xl font-extrabold text-navy-800">{c.title}</h3>
              <p className="m-0 text-sm leading-snug text-slate-500 [text-wrap:pretty]">{c.body}</p>
            </div>
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <div className="flex flex-col gap-3">
                <span className="text-[11px] font-bold uppercase tracking-[.2em] text-slate-400">Before</span>
                <div className="aspect-[4/3] overflow-hidden rounded-3xl shadow-xl transition-shadow duration-300 hover:shadow-2xl">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/${c.before}`} alt={`${c.title} — before`} className="h-full w-full object-cover" />
                </div>
              </div>
              <div className="flex flex-col gap-3">
                <span className="text-[11px] font-bold uppercase tracking-[.2em] text-gold-400">After</span>
                <div className="aspect-[4/3] overflow-hidden rounded-3xl shadow-xl transition-shadow duration-300 hover:shadow-2xl">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/${c.after}`} alt={`${c.title} — after`} className="h-full w-full object-cover" />
                </div>
              </div>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

export function VipInclusions() {
  return (
    <section className="rounded-4xl bg-white p-6 shadow-card sm:p-10">
      <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">Included</span>
      <h2 className="mb-6 mt-2 text-[28px] font-extrabold tracking-[-.02em] text-navy-800">VIP Package Inclusions</h2>
      <ul className="m-0 flex list-none flex-col p-0">
        {inclusions.map((i) => (
          <li key={i.title} className="flex items-start gap-4 border-b border-slate-100 py-4">
            <span className="mt-0.5 flex h-6 w-6 flex-none items-center justify-center rounded-full bg-navy-800">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#D9BE84" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M20 6 9 17l-5-5" />
              </svg>
            </span>
            <span className="flex flex-col gap-1">
              <span className="text-[15px] font-bold text-navy-800">{i.title}</span>
              <span className="text-[13px] leading-relaxed text-slate-500 [text-wrap:pretty]">{i.body}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function AccommodationGallery() {
  const [hero, ...rest] = HOTEL_IMAGES;
  return (
    <section className="rounded-4xl bg-white p-6 shadow-card sm:p-11">
      <div className="mb-8 flex flex-col items-center gap-2 text-center">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">Five-Star Stay</span>
        <h2 className="m-0 text-[34px] font-black uppercase tracking-[-.02em] text-navy-800">Partner Accommodation</h2>
      </div>
      <div className="flex flex-col gap-5">
        <div className="aspect-[16/9] overflow-hidden rounded-[28px] shadow-xl transition-shadow duration-300 hover:shadow-2xl">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/${hero}`} alt="Partner hotel accommodation" className="h-full w-full object-cover" />
        </div>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          {rest.map((relPath) => (
            <div
              key={relPath}
              className="aspect-[4/3] overflow-hidden rounded-3xl shadow-xl transition-shadow duration-300 hover:shadow-2xl"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/${relPath}`} alt="Partner hotel accommodation" className="h-full w-full object-cover" />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export function PaymentPolicy() {
  const terms = [
    ["Payment Options", "All major credit cards are accepted. Card payments carry an additional bank tax of approximately 15%, payable by the patient."],
    ["Recommended Method", "Cash settlement at the start of treatment is preferred, avoiding any additional charge on the total amount."],
    ["Guarantee", "A lifetime material guarantee applies to all implants, abutments and zirconium restorations listed above."],
  ] as const;

  return (
    <section className="rounded-4xl bg-[linear-gradient(165deg,#12325C,#0B1F3A_60%,#071427)] p-8 shadow-[0_26px_50px_-26px_rgba(11,31,58,.55)] sm:p-9">
      <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-300/90">Terms</span>
      <h2 className="mb-6 mt-2 text-[26px] font-extrabold tracking-[-.02em] text-white">Payment Policy</h2>
      <div className="flex flex-col gap-5">
        {terms.map(([t, b]) => (
          <div key={t} className="flex flex-col gap-1.5">
            <h3 className="m-0 text-[13px] font-bold tracking-[.06em] text-gold-300">{t}</h3>
            <p className="m-0 text-[13.5px] leading-relaxed text-white/70 [text-wrap:pretty]">{b}</p>
          </div>
        ))}
      </div>
      <div className="mt-7 flex items-center justify-between gap-4 border-t border-white/15 pt-5">
        <span className="text-xs font-semibold uppercase tracking-[.14em] text-white/45">Offer valid</span>
        <span className="text-sm font-bold text-white">30 days</span>
      </div>
    </section>
  );
}

export function AnimationCta() {
  return (
    <section className="flex flex-col gap-4 rounded-4xl bg-white p-8 shadow-card">
      <div className="flex flex-col gap-1.5">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">Your 3D Plan</span>
        <h2 className="m-0 text-xl font-extrabold tracking-[-.01em] text-navy-800">Treatment Animation</h2>
        <p className="m-0 text-[13px] leading-snug text-slate-500 [text-wrap:pretty]">
          A personalised 3D animation built from your current dental condition, showing the full process step by step.
        </p>
      </div>
      <Placeholder label="3D animation still" className="aspect-video" />
      <a
        href="#"
        className="flex items-center justify-center gap-2.5 rounded-full bg-navy-800 px-6 py-4 text-sm font-bold uppercase tracking-[.1em] text-white transition hover:bg-navy-700 hover:text-gold-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-400"
      >
        Click here to view
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.75" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 12h14" />
          <path d="m12 5 7 7-7 7" />
        </svg>
      </a>
    </section>
  );
}
