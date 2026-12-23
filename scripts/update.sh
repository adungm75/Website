#!/usr/bin/env bash
# Workstation entry point. Transfer a verified release, never the working tree or secrets.
set -euo pipefail
cd "$(dirname "$0")/.."
action=${1:?Missing operation}
host=${2:-${QUIZZ_VPS:-}}
[[ $host =~ ^root@[a-zA-Z0-9.-]+$ ]] || { echo 'Đặt QUIZZ_VPS=root@IP_VPS hoặc thêm -- root@IP_VPS.' >&2; exit 1; }
case "$action" in
  status) exec ssh "$host" 'cd /root/quizz-site && docker compose -p quizz-site -f docker-compose.prod.yml ps -a &&
    curl -fsS --max-time 10 https://quizzaidut.tech/api/health &&
    curl -fsS --max-time 10 https://quizzaidut.tech/ >/dev/null && echo' ;;
  backup) exec ssh "$host" 'bash /root/quizz-site/backup.sh' ;;
  install-backup|deploy|rollback) ;;
  *) exit 1 ;;
esac

work=$(mktemp -d)
remote=
cleanup() {
  if [[ $remote =~ ^/root/\.quizz\.[[:alnum:]]+$ ]]; then
    ssh "$host" "rm -rf -- '$remote'" || echo "Kiểm tra thư mục tạm $remote trên VPS." >&2
  fi
  rm -rf -- "$work"
}
trap cleanup EXIT
files=(scripts/backup.sh)
if [[ $action == install-backup ]]; then
  files+=(scripts/install-backup.sh)
else
  files+=(scripts/release.sh)
fi

if [[ $action == deploy ]]; then
  rev=$(git rev-parse HEAD)
  [[ $(git branch --show-current) == main && -z $(git status --porcelain) ]] ||
    { echo 'Cần làm việc trên main và commit các thay đổi trước khi cập nhật.' >&2; exit 1; }
  [[ $(git ls-remote --exit-code origin refs/heads/main | cut -f1) == "$rev" ]] ||
    { echo 'Commit hiện tại chưa trùng main trên origin.' >&2; exit 1; }
  npm run lint
  npm run typecheck
  bash scripts/test-release.sh
  [[ $(git rev-parse HEAD) == "$rev" && -z $(git status --porcelain) ]]
  mkdir "$work/src"
  (umask 022; git archive "$rev" | tar -xf - -C "$work/src")
  tag=${rev:0:12}
  (
    cd "$work/src"
    for service in server web; do
      docker build --target "$service" --label "org.opencontainers.image.revision=$rev" \
        -t "quizz-$service:$tag" .
    done
  )
  docker save -o "$work/images.tar" "quizz-server:$tag" "quizz-web:$tag"
  echo "$rev" > "$work/revision"
  (cd "$work" && sha256sum images.tar >images.sha256)
  files+=("$work/images.tar" "$work/images.sha256" "$work/revision")
fi

remote=$(ssh "$host" 'umask 077; mktemp -d /root/.quizz.XXXXXXXX')
[[ $remote =~ ^/root/\.quizz\.[[:alnum:]]+$ ]]
scp "${files[@]}" "$host:$remote/"
if [[ $action == install-backup ]]; then
  ssh "$host" "bash '$remote/install-backup.sh'"
else
  ssh "$host" "bash '$remote/release.sh' $action"
fi
