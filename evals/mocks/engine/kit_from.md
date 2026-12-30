---
expect:
  id: string
---

{
  "kit": {
    "id": "{{input.id}}",
    "label": "Orla",
    "folder": "kits/{{input.id}}"
  },
  "found": {
    "font.sans": "Orla Sans from `--font-sans` in src/styles/theme.css:9",
    "light.accent": "#0b5d4b from `--primary` in src/styles/theme.css:4",
    "light.accent-text": "#ffffff from `--primary-foreground` in src/styles/theme.css:5",
    "light.border": "#dedad2 from `--border` in src/styles/theme.css:7",
    "light.canvas": "#fbfaf7 from `--background` in src/styles/theme.css:2",
    "light.text": "#1f1d1a from `--foreground` in src/styles/theme.css:3",
    "light.text-muted": "#6b665e from `--muted-foreground` in src/styles/theme.css:6",
    "radius.md": "4px from `--radius` in src/styles/theme.css:8"
  },
  "guesses": [
    "No dark theme was found, so it is made from the light one.",
    "The font files of Orla Sans were not found, so text is in Geist where Orla Sans is not installed. Add its WOFF2 files, if its licence allows it.",
    "No logo was found. A file named logo.svg would be used."
  ],
  "ok": true,
  "errors": [],
  "warnings": [
    "font.sans starts with Orla Sans, which the kit does not bundle. Where it is not installed, text falls back to the next font."
  ]
}
