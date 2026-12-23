#!/usr/bin/env bash
# Keep the destructive Vitest database reset confined to a disposable MySQL.
set -euo pipefail
password=$(openssl rand -hex 16)
db=$(docker run -d --rm -p 127.0.0.1::3306 -e MYSQL_RANDOM_ROOT_PASSWORD=yes \
  -e MYSQL_DATABASE=thi_trac_nghiem_test -e MYSQL_USER=app -e MYSQL_PASSWORD="$password" mysql:8.4)
trap 'docker stop "$db" >/dev/null' EXIT
port=$(docker port "$db" 3306/tcp | cut -d: -f2)
for i in {1..90}; do
  if docker exec "$db" sh -ec 'MYSQL_PWD="$MYSQL_PASSWORD" mysql -h127.0.0.1 -uapp -e "SELECT 1"' >/dev/null 2>&1; then
    TEST_DATABASE_URL="mysql://app:$password@127.0.0.1:$port/thi_trac_nghiem_test" npm test
    exit
  fi
  sleep 1
done
echo 'MySQL kiểm thử chưa sẵn sàng.' >&2
exit 1
