#!/usr/bin/env bash
# Install on the existing Ubuntu VPS. Do not touch the old manual backup directories.
set -euo pipefail
cd "$(dirname "$0")"
[[ $EUID == 0 && -f /root/quizz-site/docker-compose.prod.yml ]]
install -m 700 backup.sh /root/quizz-site/backup.sh
cat >/etc/systemd/system/quizz-backup.service <<'UNIT'
[Unit]
Description=Back up quizz-site MySQL and uploads
Requires=docker.service
After=docker.service

[Service]
Type=oneshot
User=root
Environment=HOME=/root
UMask=0077
ExecStart=/bin/bash /root/quizz-site/backup.sh daily
Restart=on-failure
RestartSec=15min
UNIT
cat >/etc/systemd/system/quizz-backup.timer <<'UNIT'
[Unit]
Description=Back up quizz-site daily at 02:00 in Vietnam

[Timer]
OnCalendar=*-*-* 02:00:00 Asia/Ho_Chi_Minh
Persistent=true
AccuracySec=1min

[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
systemctl start quizz-backup.service
systemctl enable --now quizz-backup.timer
systemctl list-timers --all quizz-backup.timer
