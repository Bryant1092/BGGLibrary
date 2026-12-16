// @ts-check
//
// Lint for the Angular app (`npm run lint`, also run before every deploy by
// .github/workflows/deploy-pages.yml).
//
// Strict since the Dec 15, 2026 audit: every rule is an error and stops a deploy. (From
// 2026-11-20 to then, a "GENTLE" list of rules only warned, so a stuck deploy couldn't hit
// BGG.CON; the audit fixed all ~137 warnings, then removed the list.)
// Loose Tabletop.Events JSON is typed in src/app/model/tte.model.ts instead of `any`.
const eslint = require("@eslint/js");
const tseslint = require("typescript-eslint");
const angular = require("angular-eslint");

module.exports = tseslint.config(
  {
    files: ["**/*.ts"],
    extends: [
      eslint.configs.recommended,
      ...tseslint.configs.recommended,
      ...tseslint.configs.stylistic,
      ...angular.configs.tsRecommended,
    ],
    processor: angular.processInlineTemplates,
    rules: {
      // "app-" for screens and features, "bl-" for small shared building blocks (bl-icon,
      // bl-rich-text, [blInView]) — both are this app's own.
      "@angular-eslint/directive-selector": [
        "error",
        { type: "attribute", prefix: ["app", "bl"], style: "camelCase" },
      ],
      "@angular-eslint/component-selector": [
        "error",
        { type: "element", prefix: ["app", "bl"], style: "kebab-case" },
      ],
    },
  },
  {
    files: ["**/*.html"],
    extends: [
      ...angular.configs.templateRecommended,
      ...angular.configs.templateAccessibility,
    ],
    rules: {},
  }
);
