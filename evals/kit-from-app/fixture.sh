#!/usr/bin/env bash
# An app with a theme.
set -euo pipefail
mkdir -p src/styles
cat > package.json <<'JSON'
{ "name": "orla-web", "private": true }
JSON
cat > src/styles/theme.css <<'CSS'
:root {
  --background: #fbfaf7;
  --foreground: #1f1d1a;
  --primary: #0b5d4b;
  --primary-foreground: #ffffff;
  --muted-foreground: #6b665e;
  --border: #dedad2;
  --radius: 4px;
  --font-sans: 'Orla Sans', system-ui, sans-serif;
}
CSS
