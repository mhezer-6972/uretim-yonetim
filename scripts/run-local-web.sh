#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if [[ ! -f .env.local ]]; then
  echo "Önce .env.local.example dosyasını .env.local olarak kopyalayıp ayarlayın." >&2
  exit 1
fi

set -a
# shellcheck disable=SC1091
source .env.local
set +a

if [[ "${LOCAL_DUAL_DATABASE:-false}" != "true" ||
      "${LIVE_DB_WRITES_ACKNOWLEDGED:-false}" != "true" ]]; then
  echo "Canlı/Test yerel kipi için .env.local içinde iki onay değerini de true yapın." >&2
  exit 1
fi

if [[ -z "${VITE_CLERK_PUBLISHABLE_KEY:-}" ]]; then
  echo ".env.local içinde VITE_CLERK_PUBLISHABLE_KEY ayarlı değil." >&2
  exit 1
fi

echo "Web arayüzü başlıyor; API istekleri localhost:3001'e yönlendirilecek."
NODE_ENV=development \
  VITE_LOCAL_DUAL_DATABASE=true \
  LOCAL_API_PROXY_TARGET=http://127.0.0.1:3001 \
  PORT=5173 \
  BASE_PATH=/ \
  pnpm --filter @workspace/uretim-yonetimi run dev
