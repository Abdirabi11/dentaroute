"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { AlertTriangle, ArrowLeft, ChevronLeft, ChevronRight, RefreshCw, SkipForward, Stethoscope } from "lucide-react";
import { recordDoctorDecision, type DoctorQueueCardDto } from "@/app/actions/doctor";
import { prefetchMedia } from "@/lib/media-cache";
import { ZoomableImage } from "./ZoomableImage";

type Decision = "PLAN" | "NEED_XRAY" | "NOT_CANDIDATE";

/** Background refresh while idle, so new handoffs appear without a tap. */
const REFRESH_MS = 2 * 60 * 1000;

/** Labels for `MediaKind` values (a plain string on the DTO). */
function useKindLabel(): (kind: string) => string {
  const t = useTranslations("Doctor.kind");
  const labels: Record<string, string> = {
    PANORAMIC: t("PANORAMIC"),
    CBCT: t("CBCT"),
    PERIAPICAL: t("PERIAPICAL"),
    INTRAORAL: t("INTRAORAL"),
    PORTRAIT: t("PORTRAIT"),
    BEFORE_AFTER: t("BEFORE_AFTER"),
    VIDEO: t("VIDEO"),
    OTHER: t("OTHER"),
  };
  return (kind) => labels[kind] ?? kind;
}

/** Readable form of an ad-form slug ("full_mouth_implants"). */
function humanize(value: string | null): string | null {
  if (!value) return null;
  const text = value.replace(/_/g, " ").trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function countryName(value: string | null, locale: string): string | null {
  if (!value) return null;
  if (!/^[A-Za-z]{2}$/.test(value)) return value;
  try {
    return new Intl.DisplayNames([locale], { type: "region" }).of(value.toUpperCase()) ?? value;
  } catch {
    return value;
  }
}

/**
 * The doctor's triage screen: one patient at a time, X-rays up top, the
 * facts that matter for planning beside them, and three giant answers.
 * Decided cards drop out immediately (the server confirms in the
 * background); "Skip" moves on without answering.
 */
export function DoctorReviewStack({ cards }: { cards: DoctorQueueCardDto[] }) {
  const t = useTranslations("Doctor");
  const kindLabel = useKindLabel();
  const router = useRouter();
  const [decided, setDecided] = useState<Set<string>>(new Set());
  const [position, setPosition] = useState(0);
  const [imageIndex, setImageIndex] = useState(0);
  const [sheet, setSheet] = useState<Decision | null>(null);

  const visible = useMemo(() => cards.filter((card) => !decided.has(card.leadId)), [cards, decided]);
  const current = visible.length > 0 ? visible[position % visible.length] : null;

  // Keep the current card's images and the next two cards' downloading.
  useEffect(() => {
    if (visible.length === 0) return;
    const upcoming = [0, 1, 2].map((offset) => visible[(position + offset) % visible.length]);
    prefetchMedia(upcoming.flatMap((card) => card.media.map((media) => media.id)));
  }, [visible, position]);

  // New handoffs show up on their own: on returning to the tab, and every
  // couple of minutes while nothing is open.
  useEffect(() => {
    const refresh = () => {
      if (!sheet) router.refresh();
    };
    const interval = window.setInterval(refresh, REFRESH_MS);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", refresh);
    };
  }, [router, sheet]);

  const goToCard = useCallback(
    (delta: number) => {
      if (visible.length === 0) return;
      setPosition((p) => (p + delta + visible.length) % visible.length);
      setImageIndex(0);
    },
    [visible.length],
  );

  if (!current) {
    return (
      <Shell count={0}>
        <div className="flex flex-1 flex-col items-center justify-center gap-6 p-8 text-center">
          <span className="text-7xl" aria-hidden="true">
            ✅
          </span>
          <p className="m-0 text-3xl font-extrabold text-slate-900">{t("allCaughtUp")}</p>
          <p className="m-0 max-w-md text-lg text-slate-500">{t("allCaughtUpHint")}</p>
          <button
            type="button"
            onClick={() => router.refresh()}
            className="inline-flex h-16 items-center gap-3 rounded-2xl bg-slate-900 px-8 text-xl font-bold text-white"
          >
            <RefreshCw size={22} aria-hidden="true" />
            {t("checkAgain")}
          </button>
        </div>
      </Shell>
    );
  }

  const media = current.media;
  const image = media.length > 0 ? media[Math.min(imageIndex, media.length - 1)] : null;
  const stepImage = (delta: number) => setImageIndex((i) => (media.length === 0 ? 0 : (i + delta + media.length) % media.length));

  return (
    <Shell count={visible.length} onSkip={visible.length > 1 ? () => goToCard(1) : undefined}>
      <div className="grid min-h-0 flex-1 gap-3 p-3 lg:grid-cols-[3fr_2fr]">
        {/* Gallery */}
        <section className="flex min-h-[45vh] flex-col overflow-hidden rounded-3xl bg-slate-950 lg:min-h-0">
          <div className="relative min-h-0 flex-1">
            {image ? (
              <ZoomableImage
                key={image.id}
                mediaId={image.id}
                alt={t("imageAlt", { kind: kindLabel(image.kind), name: current.name ?? "" })}
                onSwipeNext={() => stepImage(1)}
                onSwipePrev={() => stepImage(-1)}
                unavailableLabel={t("imageUnavailable")}
              />
            ) : (
              <div className="flex h-full items-center justify-center text-lg text-slate-400">{t("noImages")}</div>
            )}
            {media.length > 1 ? (
              <>
                <GalleryArrow side="left" label={t("previousImage")} onClick={() => stepImage(-1)} />
                <GalleryArrow side="right" label={t("nextImage")} onClick={() => stepImage(1)} />
              </>
            ) : null}
            {image ? (
              <span className="pointer-events-none absolute left-3 top-3 rounded-full bg-black/60 px-3 py-1 text-sm font-bold text-white">
                {kindLabel(image.kind)}
                {media.length > 1 ? ` · ${Math.min(imageIndex, media.length - 1) + 1}/${media.length}` : ""}
              </span>
            ) : null}
          </div>
          {media.length > 1 ? (
            <div className="flex shrink-0 gap-2 overflow-x-auto p-2">
              {media.map((item, i) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setImageIndex(i)}
                  aria-label={kindLabel(item.kind)}
                  aria-pressed={i === imageIndex}
                  className={`h-12 shrink-0 rounded-lg px-4 text-sm font-bold transition ${
                    i === imageIndex ? "bg-white text-slate-900" : "bg-white/10 text-white hover:bg-white/20"
                  }`}
                >
                  {kindLabel(item.kind)}
                </button>
              ))}
            </div>
          ) : null}
        </section>

        {/* Facts */}
        <PatientFacts card={current} />
      </div>

      {/* The three answers */}
      <div className="grid shrink-0 grid-cols-3 gap-3 border-t border-slate-200 bg-white p-3">
        <BigButton color="green" label={t("decision.PLAN")} emoji="🟢" onClick={() => setSheet("PLAN")} />
        <BigButton color="amber" label={t("decision.NEED_XRAY")} emoji="🟡" onClick={() => setSheet("NEED_XRAY")} />
        <BigButton color="red" label={t("decision.NOT_CANDIDATE")} emoji="🔴" onClick={() => setSheet("NOT_CANDIDATE")} />
      </div>

      {sheet ? (
        <DecisionSheet
          key={`${current.leadId}-${sheet}`}
          card={current}
          decision={sheet}
          onClose={() => setSheet(null)}
          onDone={() => {
            setSheet(null);
            setDecided((prev) => new Set(prev).add(current.leadId));
            setImageIndex(0);
            router.refresh();
          }}
        />
      ) : null}
    </Shell>
  );
}

/* ------------------------------------------------------------------ layout */

function Shell({ count, onSkip, children }: { count: number; onSkip?: () => void; children: React.ReactNode }) {
  const t = useTranslations("Doctor");
  return (
    <div className="flex h-dvh flex-col bg-slate-100 text-slate-900">
      <header className="flex shrink-0 items-center gap-3 border-b border-slate-200 bg-white px-4 py-3">
        <Link href="/dashboard" aria-label={t("exit")} className="flex h-12 w-12 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100">
          <ArrowLeft size={24} aria-hidden="true" />
        </Link>
        <Stethoscope size={26} aria-hidden="true" className="text-indigo-600" />
        <h1 className="m-0 flex-1 truncate text-2xl font-extrabold">{t("title")}</h1>
        <span className="rounded-full bg-indigo-600 px-4 py-1.5 text-lg font-extrabold text-white tabular-nums">{t("left", { count })}</span>
        {onSkip ? (
          <button
            type="button"
            onClick={onSkip}
            className="inline-flex h-12 items-center gap-2 rounded-full border border-slate-300 px-4 text-base font-bold text-slate-600 hover:bg-slate-50"
          >
            {t("skip")}
            <SkipForward size={18} aria-hidden="true" />
          </button>
        ) : null}
      </header>
      {children}
    </div>
  );
}

function GalleryArrow({ side, label, onClick }: { side: "left" | "right"; label: string; onClick: () => void }) {
  const Icon = side === "left" ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={`absolute top-1/2 flex h-14 w-14 -translate-y-1/2 items-center justify-center rounded-full bg-black/50 text-white hover:bg-black/70 ${
        side === "left" ? "left-3" : "right-3"
      }`}
    >
      <Icon size={30} aria-hidden="true" />
    </button>
  );
}

const BIG_BUTTON_STYLE = {
  green: "bg-emerald-600 hover:bg-emerald-700",
  amber: "bg-amber-500 hover:bg-amber-600",
  red: "bg-red-600 hover:bg-red-700",
} as const;

function BigButton({ color, label, emoji, onClick }: { color: keyof typeof BIG_BUTTON_STYLE; label: string; emoji: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex h-20 items-center justify-center gap-2 rounded-2xl px-2 text-lg font-extrabold leading-tight text-white shadow-sm transition active:scale-[.98] sm:h-24 sm:gap-3 sm:text-2xl ${BIG_BUTTON_STYLE[color]}`}
    >
      <span aria-hidden="true">{emoji}</span>
      <span className="text-center">{label}</span>
    </button>
  );
}

/* ------------------------------------------------------------------- facts */

function PatientFacts({ card }: { card: DoctorQueueCardDto }) {
  const t = useTranslations("Doctor");
  const locale = useLocale();
  const format = useFormatter();
  const genderLabel: Record<string, string> = { MALE: t("gender.MALE"), FEMALE: t("gender.FEMALE"), OTHER: t("gender.OTHER"), UNDISCLOSED: t("gender.UNDISCLOSED") };
  const questionText = (q: { textEn: string; textTr: string | null }) => (locale === "tr" && q.textTr ? q.textTr : q.textEn);
  const serviceNames = card.services.map((s) => (locale === "tr" && s.nameTr ? s.nameTr : s.nameEn));
  const wants = serviceNames.length > 0 ? serviceNames.join(", ") : humanize(card.treatmentInterest);
  const who = [
    card.age !== null ? t("years", { age: card.age }) : null,
    card.gender ? (genderLabel[card.gender] ?? null) : null,
    countryName(card.country, locale),
  ].filter(Boolean);
  const body = [card.heightCm ? `${card.heightCm} cm` : null, card.weightKg ? `${card.weightKg} kg` : null].filter(Boolean);

  return (
    <section className="flex min-h-0 flex-col gap-4 overflow-y-auto rounded-3xl bg-white p-5">
      <div>
        <h2 className="m-0 text-3xl font-extrabold leading-tight">{card.name || t("unnamed")}</h2>
        {who.length > 0 ? <p className="m-0 mt-1 text-xl font-semibold text-slate-600">{who.join(" · ")}</p> : null}
        {body.length > 0 ? <p className="m-0 mt-0.5 text-base text-slate-500">{body.join(" · ")}</p> : null}
      </div>

      {card.redFlags.length > 0 ? (
        <div className="rounded-2xl border-2 border-red-300 bg-red-50 p-4">
          <p className="m-0 flex items-center gap-2 text-lg font-extrabold text-red-700">
            <AlertTriangle size={22} aria-hidden="true" />
            {t("redFlags")}
          </p>
          <ul className="m-0 mt-2 flex list-none flex-col gap-1.5 p-0">
            {card.redFlags.map((flag, i) => (
              <li key={i} className="text-lg font-bold text-red-800">
                {questionText(flag)}
                {flag.detail ? <span className="font-medium text-red-700"> — {flag.detail}</span> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="m-0 rounded-2xl bg-emerald-50 px-4 py-3 text-base font-bold text-emerald-700">{t("noRedFlags")}</p>
      )}

      <Fact label={t("wants")} value={wants ?? t("notStated")} large />
      {card.urgency ? <Fact label={t("when")} value={humanize(card.urgency) ?? ""} /> : null}

      {card.otherYes.length > 0 ? (
        <div>
          <p className="m-0 text-sm font-bold uppercase tracking-[.1em] text-slate-400">{t("otherAnswers")}</p>
          <ul className="m-0 mt-1 flex list-none flex-col gap-1 p-0">
            {card.otherYes.map((answer, i) => (
              <li key={i} className="text-base text-slate-700">
                {questionText(answer)}
                {answer.detail ? <span className="text-slate-500"> — {answer.detail}</span> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {card.latestNote ? (
        <div className="rounded-2xl bg-slate-50 p-4">
          <p className="m-0 text-sm font-bold uppercase tracking-[.1em] text-slate-400">
            {t("agentNote", { agent: card.agentName ?? t("agent") })}
          </p>
          <p className="m-0 mt-1 whitespace-pre-wrap text-base text-slate-800">{card.latestNote.body}</p>
        </div>
      ) : null}

      <p className="m-0 mt-auto text-sm text-slate-400">
        {t("sentBy", { agent: card.agentName ?? t("agent"), when: format.relativeTime(new Date(card.sentAt)) })}
        {" · "}
        {card.campaign ?? card.source}
        {" · "}
        <Link href={`/leads/${card.leadId}`} className="font-semibold text-indigo-600 hover:underline">
          {t("openLead")}
        </Link>
      </p>
    </section>
  );
}

function Fact({ label, value, large }: { label: string; value: string; large?: boolean }) {
  return (
    <div>
      <p className="m-0 text-sm font-bold uppercase tracking-[.1em] text-slate-400">{label}</p>
      <p className={`m-0 mt-0.5 font-bold text-slate-900 ${large ? "text-2xl" : "text-lg"}`}>{value}</p>
    </div>
  );
}

/* ------------------------------------------------------------ confirmation */

const REASONS: Partial<Record<Decision, readonly string[]>> = {
  NEED_XRAY: ["panoramic", "cbct", "clearerPhotos"],
  NOT_CANDIDATE: ["bone", "medicalRisk", "localDentist", "expectations"],
};

const CONFIRM_STYLE: Record<Decision, string> = {
  PLAN: "bg-emerald-600 hover:bg-emerald-700",
  NEED_XRAY: "bg-amber-500 hover:bg-amber-600",
  NOT_CANDIDATE: "bg-red-600 hover:bg-red-700",
};

/**
 * One tap to confirm, with optional one-tap reasons and a short note — the
 * doctor never has to type. "Prepare plan" can also jump straight into the
 * Offer Builder for doctors who build plans themselves.
 */
function DecisionSheet({ card, decision, onClose, onDone }: { card: DoctorQueueCardDto; decision: Decision; onClose: () => void; onDone: () => void }) {
  const t = useTranslations("Doctor");
  const router = useRouter();
  const [reason, setReason] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const reasons = REASONS[decision] ?? [];
  const reasonLabel: Record<string, string> = {
    panoramic: t("reason.panoramic"),
    cbct: t("reason.cbct"),
    clearerPhotos: t("reason.clearerPhotos"),
    bone: t("reason.bone"),
    medicalRisk: t("reason.medicalRisk"),
    localDentist: t("reason.localDentist"),
    expectations: t("reason.expectations"),
  };

  const submit = (openBuilder: boolean) => {
    setError(null);
    startTransition(async () => {
      const result = await recordDoctorDecision({
        leadId: card.leadId,
        decision,
        reason: reason ? reasonLabel[reason] : undefined,
        note: note.trim() || undefined,
      });
      if ("error" in result) {
        setError(result.error);
        return;
      }
      if (openBuilder && card.patientId) {
        router.push(`/create?patientId=${card.patientId}&leadId=${card.leadId}`);
        return;
      }
      onDone();
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
      <button type="button" aria-label={t("cancel")} onClick={onClose} className="absolute inset-0 bg-slate-900/50" />
      <div role="dialog" aria-modal="true" aria-label={t(`confirmTitle.${decision}`)} className="relative w-full max-w-2xl rounded-t-3xl bg-white p-6 shadow-2xl sm:rounded-3xl">
        <p className="m-0 text-2xl font-extrabold text-slate-900">{t(`confirmTitle.${decision}`)}</p>
        <p className="m-0 mt-1 text-lg text-slate-500">{t(`confirmHint.${decision}`, { name: card.name ?? t("unnamed") })}</p>

        {reasons.length > 0 ? (
          <div className="mt-5 flex flex-wrap gap-3">
            {reasons.map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setReason((r) => (r === key ? null : key))}
                aria-pressed={reason === key}
                className={`h-14 rounded-2xl border-2 px-5 text-lg font-bold transition ${
                  reason === key ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 bg-white text-slate-700 hover:border-slate-400"
                }`}
              >
                {reasonLabel[key]}
              </button>
            ))}
          </div>
        ) : null}

        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={2}
          maxLength={2000}
          placeholder={t("notePlaceholder")}
          className="mt-5 w-full rounded-2xl border-2 border-slate-200 px-4 py-3 text-lg text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
        />

        {error ? <p className="m-0 mt-3 text-base font-semibold text-red-600">{error}</p> : null}

        <div className="mt-5 flex flex-col gap-3 sm:flex-row">
          <button type="button" onClick={onClose} disabled={isPending} className="h-16 rounded-2xl border-2 border-slate-200 px-6 text-lg font-bold text-slate-600 sm:w-40">
            {t("cancel")}
          </button>
          <button
            type="button"
            onClick={() => submit(false)}
            disabled={isPending}
            className={`h-16 flex-1 rounded-2xl px-6 text-xl font-extrabold text-white disabled:opacity-60 ${CONFIRM_STYLE[decision]}`}
          >
            {isPending ? t("saving") : t(`confirm.${decision}`)}
          </button>
        </div>
        {decision === "PLAN" && card.patientId ? (
          <button
            type="button"
            onClick={() => submit(true)}
            disabled={isPending}
            className="mt-3 h-14 w-full rounded-2xl text-lg font-bold text-emerald-700 hover:bg-emerald-50 disabled:opacity-60"
          >
            {t("buildItMyself")}
          </button>
        ) : null}
      </div>
    </div>
  );
}
