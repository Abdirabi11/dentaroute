"use client";

import { useEffect, useMemo, type ComponentType } from "react";
import dynamic from "next/dynamic";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import PhoneInput, { isSupportedCountry } from "react-phone-number-input";
import "react-phone-number-input/style.css";
import type { ClassNamesConfig, Props as SelectProps, StylesConfig } from "react-select";
import { getCode as getCountryCode, getData as getCountryData } from "country-list";
import {
  patientFormSchema,
  type PatientFormInput,
  type PatientFormValues,
} from "@/lib/validation/patient-schema";
import { useOfferStore } from "@/lib/store/offer-store";
import type { PatientDetails } from "@/lib/types";

const CELL = "rounded-xl border border-slate-200 bg-blue-50/50 px-5 py-4 shadow-sm";
const CELL_LABEL = "mb-2 text-[10px] font-bold uppercase tracking-[.18em] text-slate-400";
const CELL_INPUT =
  "w-full border-0 bg-transparent p-0 text-[17px] font-bold tabular-nums tracking-[-.01em] text-navy-800 placeholder:font-medium placeholder:text-slate-300 focus:outline-none";
const CELL_ERROR = "mt-1 text-xs font-medium text-red-600";

/** `{ value, label }` options for the country `<Select>`, both set to the
 * country's display name — `countryOfResidence` (lib/types.ts, the
 * `patients.countryOfResidence` column) is a plain free-text string shown
 * verbatim on the offer PDF (lib/pdf/OfferDocument.tsx), so storing the ISO
 * code instead of the name would silently turn every existing "France" into
 * "FR" on the printed offer. */
interface CountryOption {
  value: string;
  label: string;
}

/**
 * `react-select` assigns its aria-live announcer region an id built from an
 * internal, module-scoped instance counter (`react-select-<n>-live-region`).
 * That counter isn't guaranteed to reach the same `<n>` on the server render
 * and the client's hydration render — Next.js's dev overlay reported exactly
 * that mismatch (`react-select-3-live-region` vs `...-8`). react-select has
 * no public prop to pin that id, so the fix is to never render it during SSR
 * at all: a client-only dynamic import means the server emits nothing for
 * this field, and the real component mounts fresh, once, entirely on the
 * client — there's nothing for hydration to diff against, so the two counts
 * can never disagree. `ssr: false` requires a Client Component, which this
 * file already is.
 */
const Select = dynamic(() => import("react-select"), {
  ssr: false,
  loading: () => <div className={`${CELL_INPUT} text-slate-300`}>Loading…</div>,
}) as ComponentType<SelectProps<CountryOption, false>>;

/** `unstyled` strips react-select's own box/border/background chrome so it
 * blends into the surrounding `CELL` container exactly like every native
 * `<input>` on this form — these `classNames` replicate `CELL_INPUT`'s look
 * for the parts that render text. */
const countrySelectClassNames: ClassNamesConfig<CountryOption, false> = {
  control: () => "cursor-pointer",
  valueContainer: () => "!p-0",
  input: () => "text-[17px] font-bold tabular-nums tracking-[-.01em] text-navy-800",
  placeholder: () => "font-medium text-slate-300",
  singleValue: () => "text-[17px] font-bold tabular-nums tracking-[-.01em] text-navy-800",
  indicatorsContainer: () => "text-slate-300",
  indicatorSeparator: () => "hidden",
  menu: () => "z-20 mt-2 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg",
  menuList: () => "py-1",
  option: ({ isSelected, isFocused }) =>
    `cursor-pointer px-3 py-2 text-sm font-semibold ${
      isSelected ? "bg-navy-800 text-white" : isFocused ? "bg-blue-50 text-navy-800" : "text-navy-800"
    }`,
};

// `unstyled` removes react-select's inline styles too, but not its layout
// primitives entirely — zeroing out the control's own min-height/padding
// here keeps it sitting flush inside `CELL` instead of adding its default
// vertical padding on top of the cell's own.
const countrySelectStyles: StylesConfig<CountryOption, false> = {
  control: (base) => ({ ...base, minHeight: 0, border: "none", background: "transparent" }),
  valueContainer: (base) => ({ ...base, padding: 0 }),
  input: (base) => ({ ...base, margin: 0, padding: 0 }),
  indicatorsContainer: (base) => ({ ...base, padding: 0 }),
};

export function PatientForm() {
  const patient = useOfferStore((s) => s.patient);
  const setPatient = useOfferStore((s) => s.setPatient);

  // RHF's `defaultValues` is captured exactly once, at this hook's first
  // call, and is never re-read afterwards — it does not track subsequent
  // changes to `patient` (e.g. `ResumeOfferLoader` finishing an async load,
  // or switching between two saved plans without a full page reload while
  // this component itself stays mounted), which is what let the form
  // render blank/stale even after the store held the correct data. `values`
  // is RHF's own mechanism for exactly this "form driven by an external,
  // asynchronously-updated source" case: it re-syncs the form whenever the
  // given object is not deep-equal to the form's current values.
  //
  // `patient.age` is a real `number | undefined` in the store, but the
  // live `<input type="number">` this form actually renders always reports
  // a string — feeding `values` the raw store shape would make that one
  // field permanently "not deep-equal" to itself on every keystroke
  // (`34 !== "34"`), forcing a full form reset (and a lost cursor/focus) on
  // every single keystroke anywhere in the age field. `formValues` mirrors
  // the DOM's own string representation instead, so the two stay
  // comparable and RHF's deep-equal check can actually short-circuit once
  // content genuinely matches.
  const formValues = useMemo<PatientFormInput>(
    () => ({ ...patient, age: patient.age !== undefined ? String(patient.age) : "" }),
    [patient],
  );

  const {
    register,
    watch,
    control,
    formState: { errors },
  } = useForm<PatientFormInput, unknown, PatientFormValues>({
    resolver: zodResolver(patientFormSchema),
    values: formValues,
    mode: "onBlur",
  });

  const countryOptions = useMemo<CountryOption[]>(
    () => getCountryData().map((c) => ({ value: c.name, label: c.name })),
    [],
  );

  // Links the Phone field's flag/dial code to whatever's chosen in Country
  // of residence — `useWatch` (rather than the `watch` subscription below)
  // re-renders just this value, not the whole form, on every keystroke/pick.
  // `country-list`'s `getCode` and `libphonenumber-js`'s `CountryCode` are
  // both ISO 3166-1 alpha-2, but not identical sets (a handful of
  // territories differ) — `isSupportedCountry` is libphonenumber's own type
  // guard, so an unsupported/unmatched name safely falls back to `undefined`
  // (and from there to the phone input's own "GB" default) instead of
  // handing the phone widget a country code it can't actually format.
  const watchedCountryName = useWatch({ control, name: "countryOfResidence" });
  const linkedCountryCode = useMemo(() => {
    const code = watchedCountryName ? getCountryCode(watchedCountryName) : undefined;
    return code && isSupportedCountry(code) ? code : undefined;
  }, [watchedCountryName]);

  useEffect(() => {
    // `watch` streams raw, unresolved field values — zod's coercion only
    // runs through `handleSubmit`, so `age` arrives here as whatever the
    // <input> holds (a string, or "" when empty). Normalize it by hand
    // before it reaches the store, which expects a real `number | undefined`.
    const subscription = watch((values) => {
      const rawAge = values.age as unknown;
      const age = rawAge === "" || rawAge == null ? undefined : Number(rawAge);
      // `caseId` is deliberately excluded: it's no longer an RHF-registered
      // field (see the input below), so `values.caseId` is always whatever
      // `defaultValues` captured at mount — stale the instant the
      // client-side generator (app/(protected)/create/page.tsx) fills in
      // the real id. Spreading it here would overwrite that real id with
      // the stale one on every single keystroke in any other field.
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { caseId: _caseId, ...rest } = values;
      setPatient({
        ...rest,
        age: age !== undefined && Number.isFinite(age) ? age : undefined,
        gender: values.gender || undefined,
      } as Partial<PatientDetails>);
    });
    return () => subscription.unsubscribe();
  }, [watch, setPatient]);

  return (
    <section className="bg-white px-6 pb-9 pt-8 sm:px-10">
      <div className="mb-5 flex items-center gap-3.5">
        <h2 className="m-0 text-xs font-bold uppercase tracking-[.2em] text-navy-800">Patient Record</h2>
        <span className="h-px flex-1 bg-[linear-gradient(90deg,rgba(11,31,58,.14),transparent)]" />
      </div>

      <form className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
        <div className={CELL}>
          <label className={CELL_LABEL}>First name</label>
          <input {...register("firstName")} placeholder="—" className={CELL_INPUT} />
          {errors.firstName ? <p className={CELL_ERROR}>{errors.firstName.message}</p> : null}
        </div>
        <div className={CELL}>
          <label className={CELL_LABEL}>Last name</label>
          <input {...register("lastName")} placeholder="—" className={CELL_INPUT} />
          {errors.lastName ? <p className={CELL_ERROR}>{errors.lastName.message}</p> : null}
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-5 py-4 shadow-sm">
          <label className={CELL_LABEL}>Case ID</label>
          <div className="flex items-center gap-1.5">
            <input
              // Not `register("caseId")`: this field is never user-edited,
              // and the id is generated *after* this form has already
              // mounted (app/(protected)/create/page.tsx's client-only
              // effect — see lib/store/offer-store.ts's hydration note).
              // React Hook Form only reflects `defaultValues` captured at
              // mount, so a registered field would keep showing "" forever;
              // reading straight from the store instead means this always
              // shows the live value. Not `disabled` either — same
              // reasoning as `readOnly` below, applied to a plain input.
              value={patient.caseId ?? ""}
              readOnly
              placeholder="Generating…"
              suppressHydrationWarning
              className={`${CELL_INPUT} cursor-not-allowed select-all text-slate-400`}
            />
            <svg
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="flex-none text-slate-300"
              aria-hidden="true"
            >
              <rect x="5" y="11" width="14" height="10" rx="2" />
              <path d="M8 11V7a4 4 0 0 1 8 0v4" />
            </svg>
          </div>
        </div>
        <div className={CELL}>
          <label className={CELL_LABEL}>Age</label>
          <input type="number" {...register("age")} placeholder="—" className={CELL_INPUT} />
          {errors.age ? <p className={CELL_ERROR}>{errors.age.message}</p> : null}
        </div>
        <div className={CELL}>
          <label className={CELL_LABEL}>Gender</label>
          <select {...register("gender")} className={`${CELL_INPUT} cursor-pointer`}>
            <option value="">Not specified</option>
            <option value="FEMALE">Female</option>
            <option value="MALE">Male</option>
            <option value="OTHER">Other</option>
            <option value="UNDISCLOSED">Prefer not to say</option>
          </select>
        </div>
        <div className={CELL}>
          <label className={CELL_LABEL}>Country of residence</label>
          <Controller
            name="countryOfResidence"
            control={control}
            render={({ field }) => (
              <Select
                unstyled
                inputId="countryOfResidence"
                options={countryOptions}
                value={countryOptions.find((option) => option.value === field.value) ?? null}
                onChange={(option) => field.onChange(option?.value ?? "")}
                onBlur={field.onBlur}
                placeholder="—"
                isClearable
                classNames={countrySelectClassNames}
                styles={countrySelectStyles}
              />
            )}
          />
        </div>
        <div className={CELL}>
          <label className={CELL_LABEL}>Email</label>
          <input {...register("email")} placeholder="—" className={CELL_INPUT} />
          {errors.email ? <p className={CELL_ERROR}>{errors.email.message}</p> : null}
        </div>
        <div className={CELL}>
          <label className={CELL_LABEL}>Phone</label>
          <Controller
            name="phone"
            control={control}
            render={({ field }) => {
              // `react-phone-number-input` requires E.164 (a leading "+")
              // and throws/warns on anything else — this schema's `phone`
              // column has no such constraint (lib/validation/patient-schema.ts's
              // `phone: z.string().optional()`), so a plan saved before this
              // library was introduced, or one entered by hand elsewhere,
              // can hold a bare national number like "05383150614". Patched
              // only on the way *into* the widget's `value` prop — never
              // written back — so existing bad data displays correctly
              // without silently rewriting what's stored until the patient
              // actually edits the field themselves.
              const safePhone =
                field.value && !field.value.startsWith("+") ? `+${field.value}` : field.value;

              return (
                <PhoneInput
                  international
                  // Not the `country` prop: on this full component (with its
                  // own flag dropdown, as opposed to the bare `Input`
                  // variant), `country` *locks* the field to one country and
                  // hides the dial-code picker entirely — the wrong fit here,
                  // since a patient's phone country doesn't always match
                  // their country of residence and the dropdown should stay
                  // usable. `defaultCountry` only *seeds* the flag/dial code,
                  // and — per this component's own state machine — stops
                  // reacting the instant the patient manually picks a country
                  // from that dropdown themselves, so this link only ever
                  // overrides a still-untouched, auto-picked default.
                  defaultCountry={linkedCountryCode ?? "GB"}
                  placeholder="—"
                  className="dental-phone-input"
                  value={safePhone}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                />
              );
            }}
          />
        </div>
      </form>
    </section>
  );
}
