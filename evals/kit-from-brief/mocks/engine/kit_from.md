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
  "found": {},
  "guesses": [
    "The font files of Orla Serif were not found, so text is in Source Serif 4 where Orla Serif is not installed. Add its WOFF2 files, if its licence allows it."
  ],
  "ok": true,
  "errors": [],
  "warnings": [
    "font.serif starts with Orla Serif, which the kit does not bundle. Where it is not installed, text falls back to the next font."
  ]
}
