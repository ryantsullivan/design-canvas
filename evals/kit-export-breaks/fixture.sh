#!/usr/bin/env bash
# A project that uses a token its kit no longer has.
set -euo pipefail
mkdir -p kits/orla/tokens src
cat > kits/orla/kit.json <<'JSON'
{ "id": "orla", "label": "Orla", "version": "1.2.0" }
JSON
cat > src/report.css <<'CSS'
.trend {
  stroke: var(--color-chart-2);
}
CSS
