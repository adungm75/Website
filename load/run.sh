#!/usr/bin/env bash
# Exercise the two release images on a private Docker network. No ports are published.
set -euo pipefail
cd "$(dirname "$0")/.."
tag=${QUIZZ_LOAD_TAG:-fresh-b5262bd}
kit=grafana/k6:1.4.2
network=quizz-load-$$
db=$network-db
api=$network-api
web=$network-web
work=$(mktemp -d)
mkdir -p .tools/load
out=$(mktemp -d "$PWD/.tools/load/run.XXXXXXXX")
echo "Results: $out"
export DATABASE_URL=mysql://app:testpass@db:3306/thi_trac_nghiem
cleanup() {
  if [[ -n ${sampler:-} ]]; then kill "$sampler" 2>/dev/null || true; fi
  docker rm -fv "$web" "$api" "$db" >/dev/null 2>&1 || true
  docker network rm "$network" >/dev/null
  rm -rf -- "$work"
}
docker network create --internal "$network" >/dev/null
trap cleanup EXIT
docker run -d --name "$db" --network "$network" --network-alias db --cpus=0.75 --memory=768m \
  -e MYSQL_DATABASE=thi_trac_nghiem -e MYSQL_USER=app -e MYSQL_PASSWORD=testpass \
  -e MYSQL_RANDOM_ROOT_PASSWORD=yes mysql:8.4 --default-time-zone=+00:00 >/dev/null
for i in {1..90}; do
  if docker exec "$db" sh -ec 'MYSQL_PWD=testpass mysql -h127.0.0.1 -uapp -e "SELECT 1"' >/dev/null 2>&1; then break; fi
  sleep 1
done
docker run -d --name "$api" --network "$network" --network-alias server --cpus=1 --memory=896m \
  -e NODE_ENV=test -e HOST=0.0.0.0 -e LOG_LEVEL=info -e PORT=3000 -e DATABASE_URL -e APP_URL=http://web \
  -e UPLOAD_DIR=/app/uploads -e TRUST_PROXY=1 -e BETTER_AUTH_SECRET="$(openssl rand -hex 32)" \
  "quizz-server:$tag" >/dev/null
docker run -d --name "$web" --network "$network" --network-alias web --cpus=0.25 --memory=96m \
  -e DOMAIN=:80 "quizz-web:$tag" >/dev/null
for i in {1..60}; do
  if docker exec "$api" node -e 'fetch("http://web/api/health").then(r=>process.exit(r.ok?0:1))' 2>/dev/null; then break; fi
  if (( i == 60 )); then docker logs --tail 20 "$api"; exit 1; fi
  sleep 2
done

# Mount only code and dependencies, never workstation credentials or uploads.
mkdir -p "$work/src/server" "$work/src/packages" "$work/src/node_modules"
chmod 755 "$work/src" "$work/src/server" "$work/src/packages"
cp -r server/{package.json,prisma,src,scripts} "$work/src/server/"
cp -r packages/shared "$work/src/packages/"
cp package.json "$work/src/"
seed() {
  docker run --rm --network "$network" -e NODE_ENV=test -e DATABASE_URL -e LOAD_LEARNERS=100 -e LOAD_PHOTO=1 \
    -v "$work/src:/work:ro" -v "$PWD/node_modules:/work/node_modules:ro" -w /work \
    --entrypoint node "quizz-server:$tag" --import tsx "$1"
}
seed server/prisma/seed.ts
python3 - "$work/photo.jpg" <<'PY'
import random, sys
from PIL import Image
# A deterministic test payload containing only noise.
Image.frombytes("L", (400,300), random.Random(42).randbytes(120000)).save(sys.argv[1], quality=55)
PY
wc -c "$work/photo.jpg"
cp load/exam.k6.js "$work/"
sample() {
  while true; do
    docker stats --no-stream --format '{{.Name}} {{.CPUPerc}} {{.MemUsage}}' "$api" "$db" "$web"
  done
}
if (( $# == 0 )); then set -- 30 50 100; fi
failed=0
for n in "$@"; do
  [[ $n =~ ^([1-9][0-9]?|100)$ ]]
  seed server/scripts/prepare-load-test.ts
  sample >"$out/$n.stats" &
  sampler=$!
  echo "Starting $n learners"
  docker run --rm --network "$network" --user "$(id -u):$(id -g)" -v "$work:/test:ro" -v "$out:/output" \
    -e K6_NO_USAGE_REPORT=true -e BASE=http://web -e PHOTO=/test/photo.jpg -e LEARNERS="$n" \
    -e LOGIN_SECONDS="${LOGIN_SECONDS:-20}" -e WORK_SECONDS="${WORK_SECONDS:-115}" \
    "$kit" run --quiet --summary-export="/output/$n.json" /test/exam.k6.js 2>&1 | tee "$out/$n.log" || failed=1
  kill "$sampler" 2>/dev/null || true
  wait "$sampler" || true
  sampler=
  docker exec -i "$db" sh -ec 'export MYSQL_PWD=testpass; exec mysql -uapp -NB thi_trac_nghiem' <<'SQL' | tee "$out/$n.db"
SELECT COUNT(*), SUM(trang_thai='da_nop' AND diem IS NOT NULL),
 (SELECT COUNT(*) FROM tra_loi t JOIN bai_thi b ON b.id=t.bai_thi_id WHERE b.ca_thi_id='tai-ca-thi'),
 (SELECT COUNT(*) FROM vi_pham v JOIN bai_thi b ON b.id=v.bai_thi_id WHERE b.ca_thi_id='tai-ca-thi' AND duoc_tinh AND anh_chup IS NOT NULL)
FROM bai_thi WHERE ca_thi_id='tai-ca-thi';
SQL
  [[ $(cat "$out/$n.db") == "$(printf '%s\t%s\t%s\t%s' "$n" "$n" "$((n*40))" "$n")" ]] || failed=1
  docker inspect -f '{{.State.OOMKilled}} {{.RestartCount}}' "$api" "$db" "$web"
done
exit "$failed"
