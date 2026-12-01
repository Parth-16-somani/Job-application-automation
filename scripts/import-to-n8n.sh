#!/usr/bin/env sh
# Imports the credentials (env-var references only) and all workflows into the
# running n8n container, keeping the fixed workflow IDs that the workflows use
# to call each other. Run after creating your n8n owner account in the browser.
set -e
cd "$(dirname "$0")/.."

echo "Importing credentials (they reference \$env variables; no secrets in the file)..."
docker compose exec -T n8n n8n import:credentials --input=/import/credentials/credentials.json

echo "Importing workflows..."
docker compose exec -T n8n n8n import:workflow --separate --input=/import/workflows

echo
echo "Done. Next steps (see docs/SETUP.md):"
echo "  1. Credentials → 'Google Sheets account' and 'Google Docs account' → Sign in with Google"
echo "  2. Run '00 · Setup & Health Check'"
echo "  3. Run '01 · Job Pipeline (Scheduler)' once, then activate/publish it"
