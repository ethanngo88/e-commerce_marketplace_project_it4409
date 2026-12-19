#!/usr/bin/env bash
# Khôi phục database production từ một bản sao lưu. GHI ĐÈ toàn bộ dữ liệu hiện có.
#   deploy/restore-db.sh backups/marketplace_20261220_020000.dump
set -euo pipefail
file="$(realpath "${1:?Cách dùng: deploy/restore-db.sh <file.dump>}")"
cd "$(dirname "$0")/.."
compose=(docker compose -f docker-compose.prod.yml)

# Đọc thử mục lục trước khi đụng tới database, để không xóa dữ liệu vì một file hỏng.
"${compose[@]}" exec -T postgres pg_restore --list < "$file" > /dev/null

read -r -p "Ghi đè toàn bộ dữ liệu hiện tại bằng $(basename "$file")? Gõ 'yes' để tiếp tục: " answer
[ "$answer" = "yes" ] || { echo "Đã hủy."; exit 1; }

"${compose[@]}" stop api
# Khôi phục chạy trong một transaction: lỗi giữa chừng thì dữ liệu cũ còn nguyên, nên dù
# thành công hay thất bại cũng bật lại API.
trap '"${compose[@]}" start api' EXIT
"${compose[@]}" exec -T postgres sh -c \
  'pg_restore --clean --if-exists --no-owner --single-transaction -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < "$file"
# Xóa cache để không trả dữ liệu cũ. Không FLUSHALL: Redis còn giữ danh sách
# tài khoản vừa bị khóa (auth:banned:*).
"${compose[@]}" exec -T redis redis-cli DEL categories:tree admin:stats:overview
