#!/usr/bin/env bash
# 从 .env.example 生成 .env，随机填好密码和密钥。.env 不进仓库。
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f .env ] && { echo ".env 已存在"; exit 0; }
rand() { node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"; }
sed -e "s|^TV_APP_PASSWORD=.*|TV_APP_PASSWORD=$(rand)|" \
    -e "s|^TV_AUTH_PASSWORD=.*|TV_AUTH_PASSWORD=$(rand)|" \
    -e "s|^TV_MASTER_KEY=.*|TV_MASTER_KEY=$(node -e "console.log(require('crypto').randomBytes(32).toString('base64'))")|" \
    .env.example > .env
echo "已生成 .env"
