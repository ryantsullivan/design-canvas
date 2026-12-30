#!/usr/bin/env bash
# A small app's stylesheet, with no designs.
set -euo pipefail
mkdir -p src
cat > src/checkout.css <<'CSS'
.checkout { padding: 24px; }
.checkout button[type='submit'] { border-radius: 16px; padding: 8px 16px; }
CSS
