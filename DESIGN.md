---
name: Operate
description: Internal multi-branch operations system for Capybara Coffee — dense, honest, restrained
colors:
  canvas: "#f7f6f2"
  panel: "#ffffff"
  panel-2: "#f4f2ec"
  line: "#e2ded4"
  line-strong: "#c9c2b4"
  control-line: "#7d8a82"
  fg-1: "#191d1b"
  fg-2: "#454f49"
  fg-3: "#5f6b64"
  fg-4: "#67726b"
  accent: "#2c6f4c"
  accent-text: "#24624a"
  accent-soft: "#e9f2ec"
  positive: "#1f6b45"
  positive-soft: "#eaf4ee"
  negative: "#a63b30"
  negative-soft: "#fbebe8"
  warn: "#8a5a17"
  warn-soft: "#fbf3e4"
  series-primary: "#2c6f4c"
  series-neutral: "#55605a"
  series-track: "#e9e6df"
  focus: "#2c6f4c"
typography:
  title:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "20px"
    fontWeight: 600
  value:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "30px"
    fontWeight: 550
  body:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
  label:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 500
  note:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 400
  numeric:
    fontFamily: "JetBrains Mono, ui-monospace, monospace"
    fontSize: "13px"
    fontWeight: 400
rounded:
  panel: "10px"
  control: "8px"
  element: "6px"
spacing:
  panel-pad-x: "18px"
  panel-pad-y: "16px"
  section-gap: "24px"
  control-h: "30px"
components:
  panel:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.fg-1}"
    rounded: "{rounded.panel}"
    padding: "16px 18px"
  kpi-card:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.fg-1}"
    rounded: "{rounded.panel}"
    padding: "16px 18px"
  pill-active:
    backgroundColor: "{colors.accent-soft}"
    textColor: "{colors.accent-text}"
    rounded: "999px"
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.accent-fg}"
    rounded: "{rounded.control}"
---

# Design System: Operate

<!-- impeccable:design-map -->
Name: Operate
Colors: canvas #f7f6f2, panel #ffffff, panel-2 #f4f2ec, line #e2ded4, line-strong #c9c2b4, control-line #7d8a82, fg-1 #191d1b, fg-2 #454f49, fg-3 #5f6b64, fg-4 #67726b, accent #2c6f4c, accent-text #24624a, accent-soft #e9f2ec (+10 more in the frontmatter)
Fonts: Inter (title, value, body, label, note); JetBrains Mono (numeric)
Type sizes: title 20px, value 30px, body 13px, label 12px, note 12px, numeric 13px
Spacing: panel-pad-x 18px, panel-pad-y 16px, section-gap 24px, control-h 30px
Radius: panel 10px, control 8px, element 6px
North Star: "The clean ledger" — an operations system that reads like a well-kept
Rules:
- The Meaning Rule. Color only appears where it means something: accent = selection/action,
- The Quiet Accent Rule. The accent covers ≤10% of any screen and never fills whole panels;
- The Readable Label Rule. Every control and data group carries a visible label ("Boutique",
- The Border Rule. Boundaries are `--ui-line` 1px borders; shadows are not a layout device.
Elevation:
- Resting: 0 1px 2px rgba(25,29,27,.05)
- Raised: 0 10px 24px -14px rgba(25,29,27,.35)
Don't:
- Don't invent content to imitate a mockup: no fake revenue, no fictitious activity widgets.
- Don't color every chart series differently; one accent + neutral contrast by shape.
- Don't use gradients, glows, glass effects, or loud blue/purple decoration.
- Don't put icon badges on KPI cards or repeat tiny-uppercase label styles as a pattern.
- Don't nest cards inside cards; use `--ui-panel-2` insets instead.
- Don't repoint legacy global tokens (`--accent`, `--surface`, `--fg`, `--line`) globally —
- Don't change calculations, permissions, API contracts or copy claims in a visual pass.
- Don't let color alone encode state or meaning (active tab, status, ratings keep text/shape).
Do:
- Do render real sibling routes as underline tabs (ModuleTabs) in a single header row with a
- Do use tabular numerals (mono) for any figure that is compared or summed.
- Do keep exact signed values with `−฿` (never parentheses, never unsigned red).
- Do fetch series colors from the palette (`--ui-series-*` / semantic tokens), never ad-hoc hex.
- Do show honest empty states ("No data" ≠ "OK"); label what a filter actually covers.
- Do scope visual change per module (bridge classes) and keep shared primitives opt-in.
- Do let tables scroll inside their own region; the page never scrolls horizontally.
Components (5): Buttons, Module tabs (`module-tabs.tsx`), Chips (filter pills), Navigation, Status surfaces (signature)
Map: src/lib/shop-colors.ts
Map: src/components/ui/
Map: src/app/globals.css
Full: .impeccable/design-full.md (read a section when you need its detail)
