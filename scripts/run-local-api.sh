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

for key in DATABASE_URL CLERK_PUBLISHABLE_KEY CLERK_SECRET_KEY; do
  if [[ -z "${!key:-}" ]]; then
    echo ".env.local içinde $key ayarlı değil." >&2
    exit 1
  fi
done

echo "API yerel geliştirme modunda başlıyor; Gmail arka plan alıcısı kapalı."
NODE_ENV=development LOCAL_DUAL_DATABASE=true PORT=3001 \
  pnpm --filter @workspace/api-server run dev
