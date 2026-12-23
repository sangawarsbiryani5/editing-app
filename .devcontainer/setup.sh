#!/usr/bin/env bash
# Runs once, when the codespace is created: PostgreSQL, FFmpeg, the app and its database.
set -euo pipefail
cd "$(dirname "$0")/.."

sudo apt-get update || true # an outdated third-party source in the base image must not stop the setup
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends ffmpeg postgresql
sudo service postgresql start
until sudo -u postgres pg_isready -q; do sleep 1; done

if [ ! -f .env ]; then
  password=$(openssl rand -hex 16)
  sudo -u postgres psql -qc "create role studio login password '$password'" -c "create database studio owner studio"
  sed -e "s|^DATABASE_URL=.*|DATABASE_URL=postgres://studio:$password@localhost:5432/studio|" \
      -e "s|^APP_SECRET=.*|APP_SECRET=$(openssl rand -hex 32)|" .env.example > .env
fi

npm ci
npm run migrate
npm run build
