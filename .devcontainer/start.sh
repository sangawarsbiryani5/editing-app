#!/usr/bin/env bash
# Runs each time the codespace starts. Logs: /tmp/web.log and /tmp/worker.log
set -euo pipefail
cd "$(dirname "$0")/.."

if [ -n "${CODESPACE_NAME:-}" ]; then
  export APP_URL="https://$CODESPACE_NAME-3000.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-app.github.dev}"
fi
sudo service postgresql start
until sudo -u postgres pg_isready -q; do sleep 1; done

setsid nohup npm run worker > /tmp/worker.log 2>&1 < /dev/null &
setsid nohup npm start > /tmp/web.log 2>&1 < /dev/null &
for _ in $(seq 60); do
  curl -sf localhost:3000/api/health > /dev/null && { echo "The app is running: ${APP_URL:-http://localhost:3000}"; exit 0; }
  sleep 1
done
echo "The app did not start. See /tmp/web.log" >&2
exit 1
