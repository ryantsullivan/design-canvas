---
expect:
  kit: string
---

{
  "kit": "orla",
  "warnings": [],
  "last_version": "1.2.0",
  "breaking": [
    "The token `color.chart-2` is gone from the light tokens.",
    "The token `color.chart-2` is gone from the dark tokens."
  ],
  "changes": [
    "Changed files: tokens/light.json, tokens/dark.json."
  ],
  "gone": [
    {
      "token": "color.chart-2",
      "instead": "color.chart-3",
      "used": [
        "src/report.css:2"
      ]
    }
  ],
  "version": "2.0.0"
}
