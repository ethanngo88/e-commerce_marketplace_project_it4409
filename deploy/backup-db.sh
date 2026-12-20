#!/usr/bin/env bash
# Sao lưu database production, giữ 7 bản gần nhất (docs/09_Deployment_Guide.md mục 7.2).
#   deploy/backup-db.sh [thư-mục-lưu]      # mặc định: ./backups
# Cron hằng ngày lúc 2 giờ sáng:
#   0 2 * * * cd /đường/dẫn/marketplace && deploy/backup-db.sh >> backups/backup.log 2>&1
set -euo pipefail
# Bản sao lưu chứa email, số điện thoại, địa chỉ của khách: chỉ chủ sở hữu đọc được.
umask 077
cd "$(dirname "$0")/.."

dir="${1:-backups}"
keep=7
mkdir -p "$dir"
file="$dir/marketplace_$(date +%Y%m%d_%H%M%S).dump"

# Ghi ra file tạm trước: pg_dump hỏng giữa chừng thì không để lại bản sao lưu cụt.
trap 'rm -f "$file.tmp"' EXIT
docker compose -f docker-compose.prod.yml exec -T postgres \
  sh -c 'pg_dump --format=custom --no-owner -U "$POSTGRES_USER" "$POSTGRES_DB"' > "$file.tmp"
mv "$file.tmp" "$file"

ls -1t "$dir"/marketplace_*.dump | tail -n +$((keep + 1)) | xargs -r rm --
echo "$(date '+%F %T') $file $(du -h "$file" | cut -f1)"
