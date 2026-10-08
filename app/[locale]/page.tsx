import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { homePathFor } from "@/lib/home-path";

function DiamondMark() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
      <path d="M12 3 4 9l8 12 8-12-8-6Z" />
      <path d="M4 9h16" />
      <path d="M12 3 9 9l3 12 3-12-3-6" />
    </svg>
  );
}

const FEATURES = [
  {
    title: "FDI Dental Charting",
    body: "Chart every finding and planned procedure on a true anatomical odontogram, tooth by tooth.",
  },
  {
    title: "Instant Treatment Plans",
    body: "Toggle a procedure and watch it chart, price and total itself — no drafts, no delays.",
  },
  {
    title: "Luxury Offer PDFs",
    body: "Export a boardroom-ready treatment proposal, styled for the patient, in one click.",
  },
];

export default async function Home() {
  const session = await getServerSession(authOptions);
  if (session) redirect(homePathFor(session.user.role));

  return (
    <main className="flex min-h-screen flex-col bg-navy-900 text-white">
      <header className="mx-auto flex w-full max-w-[1080px] items-center justify-between px-6 py-7">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-[14px] border border-gold-400/50 bg-[linear-gradient(160deg,rgba(200,169,106,.22),rgba(200,169,106,.04))] text-gold-300">
            <DiamondMark />
          </span>
          <span className="text-[13px] font-extrabold uppercase tracking-[.22em] text-white">EUROPE DENTAL CLINIC</span>
        </div>
        <Link
          href="/login"
          className="rounded-full border border-gold-400/50 bg-white/[.06] px-5 py-2.5 text-[12.5px] font-bold uppercase tracking-[.12em] text-gold-300 transition hover:bg-white/[.1]"
        >
          Sign In
        </Link>
      </header>

      <section className="relative mx-auto flex w-full max-w-[1080px] flex-1 flex-col items-start justify-center gap-8 px-6 py-20">
        <div className="pointer-events-none absolute -right-24 -top-10 h-[420px] w-[420px] rounded-full bg-[radial-gradient(circle_at_30%_30%,rgba(200,169,106,.18),transparent_68%)]" />
        <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[.06] px-4 py-1.5 text-[11px] font-bold uppercase tracking-[.18em] text-white/70">
          Treatment Plan &amp; Offer Generator
        </span>
        <h1 className="m-0 max-w-[16ch] text-[clamp(38px,6vw,68px)] font-black leading-[.98] tracking-[-.02em] text-white [text-wrap:balance]">
          Bespoke treatment proposals, built in minutes.
        </h1>
        <p className="max-w-[56ch] text-base leading-relaxed text-white/65 [text-wrap:pretty]">
          Chart the mouth, plan the treatment, price it instantly, and hand your patient a luxury PDF offer they&apos;ll actually want to say yes to.
        </p>
        <Link
          href="/login"
          className="rounded-full bg-[linear-gradient(120deg,#D9BE84,#C8A96A)] px-7 py-3.5 text-sm font-bold uppercase tracking-[.14em] text-navy-900 shadow-lux transition hover:brightness-105"
        >
          Sign In to Continue
        </Link>
      </section>

      <section className="border-t border-white/10 bg-navy-800/60">
        <div className="mx-auto grid w-full max-w-[1080px] grid-cols-1 gap-6 px-6 py-14 sm:grid-cols-3">
          {FEATURES.map((f) => (
            <div key={f.title} className="rounded-3xl border border-white/10 bg-white/[.03] p-6">
              <h2 className="m-0 text-base font-bold text-white">{f.title}</h2>
              <p className="mt-2 text-sm leading-relaxed text-white/55 [text-wrap:pretty]">{f.body}</p>
            </div>
          ))}
        </div>
      </section>

      <footer className="mx-auto w-full max-w-[1080px] px-6 py-8 text-center text-xs text-white/35">
        © {new Date().getFullYear()} Europe Dental Clinic. Internal treatment planning tool.
      </footer>
    </main>
  );
}
