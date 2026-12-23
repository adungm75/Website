#!/usr/bin/env bash
# Shared by the release transaction and the systemd timer. Only prune our own complete sets.
set -euo pipefail
umask 077

retain() {
  local folder=$1 keep=$2 name
  local -a completed=()
  for name in "$folder"/*; do
    if [[ -d $name && ! -L $name && -f $name/SHA256SUMS &&
          ${name##*/} =~ ^[0-9]{8}-[0-9]{6}$ ]]; then
      completed+=("$name")
    fi
  done
  if (( ${#completed[@]} > keep )); then
    rm -r -- "${completed[@]:0:${#completed[@]}-keep}"
  fi
}

snapshot() (
  export TZ=Asia/Ho_Chi_Minh
  local kind=$1 base="$HOME/quizz-backups" stamp stage source server
  stamp=$(date +%Y%m%d-%H%M%S)
  mkdir -p "$base/$kind"
  stage=$(mktemp -d "$base/.incomplete.XXXXXXXX")
  trap 'rm -rf -- "$stage"' EXIT
  cd "$stage"
  source="$project-db-1"
  server="$project-server-1"
  [[ $(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/var/lib/mysql"}}{{.Name}}{{end}}{{end}}' "$source") == "${project}_db_data" ]]
  [[ $(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/app/uploads"}}{{.Name}}{{end}}{{end}}' "$server") == "${project}_uploads" ]]
  docker exec "$source" sh -ec 'export MYSQL_PWD="$MYSQL_ROOT_PASSWORD"
    exec mysqldump -uroot --single-transaction --set-gtid-purged=OFF --routines --triggers --hex-blob --default-character-set=utf8mb4 thi_trac_nghiem' |
    gzip >database.sql.gz
  gzip -dc database.sql.gz | tail -n 6 | grep -q 'Dump completed'
  # The API can be stopped during a release. Mount its data read-only in a short-lived container.
  docker run --rm --network none --user 0:0 --volumes-from "$server:ro" --entrypoint tar \
    "$(docker inspect -f '{{.Image}}' "$server")" -C /app -czf - uploads >uploads.tar.gz
  tar -tzf uploads.tar.gz >/dev/null
  docker inspect -f '{{.Config.Image}}' "$server" >image
  sha256sum database.sql.gz uploads.tar.gz image >SHA256SUMS
  sha256sum -c SHA256SUMS
  cd "$base"
  mv -T "$stage" "$kind/$stamp"
  trap - EXIT
  echo "Đã sao lưu tại $base/$kind/$stamp"
  case "$kind" in
    daily)
      mkdir -p weekly
      # Preserve the first successful snapshot of each ISO week even after a missed Sunday.
      week=$(date +%G-%V)
      last=$(find weekly -mindepth 1 -maxdepth 1 -type d -name '????????-??????' -printf '%f\n' | sort | tail -1)
      if [[ -z $last || $(date -d "${last:0:8}" +%G-%V) != "$week" ]]; then
        cp -al "$kind/$stamp" "weekly/$stamp"
      fi
      retain weekly 4
      retain daily 7 ;;
    release) retain release 2 ;;
    manual) retain manual 7 ;;
  esac
)

if [[ ${BASH_SOURCE[0]} == "$0" ]]; then
  cd "$HOME/quizz-site"
  project=quizz-site
  exec 9>operation.lock
  flock -w 900 9
  case ${1:-manual} in
    daily|manual) snapshot "${1:-manual}" ;;
    *) exit 1 ;;
  esac
fi
