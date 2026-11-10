#!/bin/bash
# TEST ONLY — starts (or restarts) the local Projects test server:
#   - builds the production bundle WITHOUT the preview-login override baked in
#     (login page = the normal Email/Password credentials form from .env.local flags)
#   - boots `next start` on :3101 against the isolated local PostgREST stack
# It never writes to .env.local and never touches the hosted project.
# Usage: bash scripts/local-test-stack/start-test-server.sh
set -euo pipefail
cd "$(dirname "$0")/../.."  # repo root

PORT=3101

# 1. Build without the preview-login page (empty string overrides .env.local)
NEXT_PUBLIC_PREVIEW_MODE="" npm run build > /tmp/projects-test-build.log 2>&1 \
  && echo "build OK" || { echo "build FAILED — see /tmp/projects-test-build.log"; exit 1; }

# 2. Free the port
PID=$(lsof -iTCP:$PORT -sTCP:LISTEN -P -t 2>/dev/null | head -1 || true)
if [[ -n "${PID:-}" ]]; then kill "$PID" 2>/dev/null || true; sleep 1; fi

# 3. Token for the service client (fixed local test secret, scratch DB only)
node scripts/local-test-stack/jwts.mjs service > /tmp/projects-svc-jwt.txt

# 4. Start against the isolated stack (PostgREST+proxy must be running: postgrest
#    scripts/local-test-stack/postgrest.conf and node scripts/local-test-stack/proxy.mjs)
PORT=$PORT \
NEXTAUTH_URL="http://localhost:$PORT" \
PREVIEW_AUTH_PASSWORD="" \
SUPABASE_URL="http://127.0.0.1:3002" \
SUPABASE_SERVICE_ROLE_KEY="$(cat /tmp/projects-svc-jwt.txt)" \
  nohup npx next start -p $PORT > /tmp/projects-test-server.log 2>&1 &
disown

sleep 6
if curl -s -o /dev/null -w '' "http://localhost:$PORT/"; then
  echo "test server ready → http://localhost:$PORT (login as leo.lecee@gmail.com or pierre@capybaracoffeethailand.com, passwordless)"
else
  echo "server did not come up — see /tmp/projects-test-server.log"; exit 1
fi
