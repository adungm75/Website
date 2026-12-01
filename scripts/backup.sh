#!/usr/bin/env sh
# Daily backup of the production stack: a dump of the database and the evidence photos.
# Keeps the last $KEEP_DAYS days in $BACKUP_DIR. Example crontab line (02:30 every night):
#   30 2 * * * cd /srv/thi-trac-nghiem && scripts/backup.sh >> backups/backup.log 2>&1
# NOT TESTED yet: written on a machine without Docker (see README, "Triển khai lên VPS").
set -eu

COMPOSE="docker compose -f docker-compose.prod.yml"
BACKUP_DIR=${BACKUP_DIR:-./backups}
KEEP_DAYS=${KEEP_DAYS:-14}
STAMP=$(date -u +%Y%m%d-%H%M%S)

# Only the owner may read the folder and the dumps: they hold personal data.
umask 077
mkdir -p "$BACKUP_DIR"

# A consistent snapshot of InnoDB tables without locking the exams in progress.
$COMPOSE exec -T db sh -c \
  'exec mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" --single-transaction --routines --triggers thi_trac_nghiem' \
  | gzip > "$BACKUP_DIR/db-$STAMP.sql.gz"

$COMPOSE exec -T server tar -C /app -czf - uploads > "$BACKUP_DIR/uploads-$STAMP.tar.gz"

find "$BACKUP_DIR" -name 'db-*.sql.gz' -mtime +"$KEEP_DAYS" -delete
find "$BACKUP_DIR" -name 'uploads-*.tar.gz' -mtime +"$KEEP_DAYS" -delete

echo "Backup $STAMP done in $BACKUP_DIR"
# Restore: gunzip -c db-<stamp>.sql.gz | docker compose -f docker-compose.prod.yml exec -T db \
#   sh -c 'exec mysql -uroot -p"$MYSQL_ROOT_PASSWORD" thi_trac_nghiem'
