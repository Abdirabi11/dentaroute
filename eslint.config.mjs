import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Bans `Date#toLocaleString`/`Date#toLocaleDateString` under app/ — both
  // render in the *viewer's* browser timezone/locale rather than the
  // clinic's, which is exactly the "browser-timezone rendering" regression
  // this project has already had to fix once (see lib/pdf/format-pdf-date.ts
  // and app/api/offer/pdf/route.tsx's own notes on that). Scoped to app/
  // only: lib/pdf/** has its own deliberate, locale-table-driven use of
  // `toLocaleDateString` (format-pdf-date.ts) that is the correct pattern,
  // not a regression, so it must stay exempt.
  {
    files: ["app/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "CallExpression[callee.property.name='toLocaleString']",
          message:
            "Date#toLocaleString renders in the viewer's browser timezone/locale. Use next-intl's useFormatter/getFormatter, or lib/datetime.ts's clinicFormatter/clinicDateFormatter.",
        },
        {
          selector: "CallExpression[callee.property.name='toLocaleDateString']",
          message:
            "Date#toLocaleDateString renders in the viewer's browser timezone/locale. Use next-intl's useFormatter/getFormatter, or lib/datetime.ts's clinicFormatter/clinicDateFormatter.",
        },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Reference-only design export, not part of the app — see tsconfig.json.
    "Actual/**",
  ]),
]);

export default eslintConfig;
