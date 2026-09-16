import { parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js";

export interface ParsedPhone {
  raw: string;
  e164: string | null;
  country: CountryCode | null;
  valid: boolean;
}

/**
 * Normalizes a lead/patient-entered phone number. `parsePhoneNumberFromString`
 * itself never throws on malformed input (unlike `parsePhoneNumber`, which
 * raises a `ParseError`) — the try/catch below is belt-and-suspenders on top
 * of that guarantee, since a bad phone number must never take down a lead
 * save.
 *
 * `country` is populated whenever the library can structurally parse a
 * number, independent of `valid` — this mirrors the `Lead` schema itself
 * (`phoneCountry` and `phoneInvalid` are separate columns), so a clearly
 * mistyped number still records which country it was dialed for.
 */
export function parsePhone(raw: string, hintCountry?: CountryCode): ParsedPhone {
  try {
    const phoneNumber = parsePhoneNumberFromString(raw, hintCountry);
    if (!phoneNumber) {
      return { raw, e164: null, country: null, valid: false };
    }

    const valid = phoneNumber.isValid();
    return {
      raw,
      e164: valid ? phoneNumber.number : null,
      country: phoneNumber.country ?? null,
      valid,
    };
  } catch {
    return { raw, e164: null, country: null, valid: false };
  }
}
