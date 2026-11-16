#!/usr/bin/env bash
# Deploys cloud mode with the settings scripts/deploy-cloud-wizard.sh saved (.env.cloud, .env.cloud-secrets).
set -euo pipefail
cd "$(dirname "$0")/.."
[[ -f .env.cloud && -f .env.cloud-secrets ]] || { echo "run scripts/deploy-cloud-wizard.sh first" >&2; exit 1; }
set -a; source .env.cloud; set +a
# Tables first: the code being deployed may already expect the newest migration.
npx wrangler d1 migrations apply DB --remote
npx wrangler deploy --var MODE:cloud --var "BASE_URL:$BASE_URL" --var "EMAIL_FROM:$EMAIL_FROM" --secrets-file .env.cloud-secrets
# Publish Core's versions with one request now, before anyone opens a Document (worker/component-versions.js).
curl -fsS -o /dev/null "$BASE_URL/api/component-versions" && echo "Core versions published"
