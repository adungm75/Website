#!/usr/bin/env bash
# Run on the VPS. The existing Compose file owns the domain, credentials and volumes.
set -euo pipefail
umask 077
bundle=$(cd "$(dirname "$0")" && pwd)
cd "$HOME/quizz-site"
project=quizz-site
site=https://quizzaidut.tech
config=docker-compose.prod.yml
fail() { echo "$*" >&2; exit 1; }
compose() { docker compose -p "$project" -f "$config" "$@"; }
image() { docker inspect -f '{{.Config.Image}}' "$project-$1-1"; }
volume() { docker inspect -f "{{range .Mounts}}{{if eq .Destination \"$2\"}}{{.Name}}{{end}}{{end}}" "$project-$1-1"; }
mounts() {
  [[ $(compose ps -q db) == "$db" && $(volume db /var/lib/mysql) == "${project}_db_data" &&
     $(volume server /app/uploads) == "${project}_uploads" &&
     $(volume web /data) == "${project}_caddy_data" && $(volume web /config) == "${project}_caddy_config" ]]
}
idle() {
  local active
  active=$(docker exec -i "$db" sh -ec 'export MYSQL_PWD="$MYSQL_PASSWORD"
    exec mysql -u"$MYSQL_USER" -NB thi_trac_nghiem' <<'SQL'
SELECT (SELECT COUNT(*) FROM bai_thi WHERE trang_thai='dang_lam') +
       (SELECT COUNT(*) FROM ca_thi WHERE huy_luc IS NULL
          AND mo_luc<=UTC_TIMESTAMP(3) AND dong_luc>UTC_TIMESTAMP(3));
SQL
)
  [[ $active == 0 ]] || fail 'Có ca thi đang mở hoặc bài đang làm. Dừng cập nhật.'
}
migrations() {
  docker run --rm --network none --entrypoint sh "$1" -ec \
    'cd /app/server/prisma/migrations; sha256sum */migration.sql'
}
start_apps() {
  compose up -d --no-build --pull never --no-deps server web || return 1
  local reply
  for i in {1..45}; do
    if reply=$(curl -fsS --max-time 4 "$site/api/health" 2>/dev/null) &&
       [[ $reply == *'"status":"ok"'* && $reply == *'"database":"ok"'* ]] &&
       curl -fsS --max-time 4 "$site/" >/dev/null 2>&1 && mounts; then
      echo "$reply"
      return 0
    fi
    sleep 2
  done
  return 1
}
recover() {
  trap - EXIT INT TERM HUP
  echo 'Đang khôi phục phiên bản trước.' >&2
  cp "$bundle/current.yml" "$config"
  start_apps || echo 'Khôi phục chưa thành công. Kiểm tra log web và API.' >&2
  exit 1
}
exec 9>operation.lock
flock -n 9 || fail 'Đang sao lưu hoặc triển khai.'
db=$(compose ps -q db)
[[ -n $db && $(docker inspect -f '{{.State.Health.Status}}' "$db") == healthy ]] ||
  fail 'MySQL chưa sẵn sàng.'
mounts || fail 'Container hoặc volume khác cấu hình quizz-site.'
idle
# Keep the original bootstrap revision file untouched. Read the live commit from the container.
current_rev=$(docker inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$project-server-1")
[[ $current_rev =~ ^[0-9a-f]{40}$ ]] || fail 'Không xác định được commit đang chạy.'
current=$(image server)
current=${current#quizz-server:}
[[ $current =~ ^(fresh-)?[0-9a-f]{7,40}$ && $(image web) == "quizz-web:$current" ]]
case ${1:-} in
  deploy)
    rev=$(cat "$bundle/revision")
    [[ $rev =~ ^[0-9a-f]{40}$ ]]
    tag=${rev:0:12}
    [[ $tag != "$current" ]] || { echo 'Bản này đang chạy.'; exit 0; }
    (cd "$bundle" && sha256sum -c images.sha256 && docker load -i images.tar) ;;
  rollback)
    [[ -s previous-release ]] || fail 'Chưa có phiên bản để quay lại.'
    read -r tag rev <previous-release
    [[ $tag =~ ^(fresh-)?[0-9a-f]{7,40}$ && $rev =~ ^[0-9a-f]{40}$ ]] ;;
  *) exit 1 ;;
esac
for service in server web; do
  ref="quizz-$service:$tag"
  [[ $(docker image inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$ref") == "$rev" &&
     $(docker image inspect -f '{{.Architecture}}' "$ref") == "$(docker version -f '{{.Server.Arch}}')" ]] ||
    fail "Image $service sai commit hoặc kiến trúc."
  grep -Eq "^    image: quizz-$service:$current$" "$config" || fail 'Thẻ image trong Compose đã thay đổi.'
done
before=$(migrations "quizz-server:$current")
after=$(migrations "quizz-server:$tag")
[[ -n $before && $before == "$after" ]] ||
  fail 'Migration thay đổi. Cần rà soát riêng việc chuyển và khôi phục CSDL trước khi triển khai.'
cp "$config" "$bundle/current.yml"
sed -E "s/^(    image: quizz-(web|server):)$current$/\\1$tag/" "$config" >"$bundle/next.yml"
docker compose --project-directory "$PWD" -p "$project" -f "$bundle/next.yml" config -q
source "$bundle/backup.sh"
idle
trap recover EXIT
trap 'exit 1' INT TERM HUP
compose stop web server
idle
snapshot release
cp "$bundle/next.yml" "$config"
start_apps || fail 'Kiểm tra sau cập nhật thất bại.'
[[ $(image server) == "quizz-server:$tag" && $(image web) == "quizz-web:$tag" ]]
obsolete=
if [[ -s previous-release ]]; then
  read -r obsolete _ <previous-release
fi
printf '%s %s\n' "$current" "$current_rev" >"$bundle/previous"
mv "$bundle/previous" previous-release
trap - EXIT INT TERM HUP
# Only retire the superseded rollback pair created by this workflow.
if [[ $obsolete =~ ^[0-9a-f]{12}$ && $obsolete != "$tag" && $obsolete != "$current" ]]; then
  for service in web server; do
    old="quizz-$service:$obsolete"
    if users=$(docker ps -aq --filter "ancestor=$old") && [[ -z $users ]]; then
      docker image rm "$old" || echo "Giữ lại $old để kiểm tra sau." >&2
    fi
  done
fi
compose ps
