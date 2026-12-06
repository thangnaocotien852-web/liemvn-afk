#!/usr/bin/env bash
# Chay bot tiet kiem RAM, tu khoi dong lai khi bi sap.
# Doi gioi han RAM: HEAP_MB=512 bash start.sh
# Dieu khien tren web. Dung menu terminal cu: MENU=1 bash start.sh
cd "$(dirname "$0")" || exit 1
export MALLOC_ARENA_MAX=2
# Termux: giu may khong ngu khi tat man hinh
command -v termux-wake-lock >/dev/null 2>&1 && termux-wake-lock
trap 'exit 0' INT TERM
fails=0
while true; do
  began=$(date +%s)
  node --max-old-space-size="${HEAP_MB:-768}" bot.js
  code=$?
  # thoat binh thuong (Ctrl+C) thi dung han
  [ "$code" -eq 0 ] && break
  if [ $(( $(date +%s) - began )) -lt 60 ]; then fails=$((fails + 1)); else fails=0; fi
  if [ "$fails" -ge 5 ]; then
    echo "$(date '+%F %T') | PROCESS | sap 5 lan lien tiep (ma $code), dung han" | tee -a disconnect.log
    exit "$code"
  fi
  delay=$(( 10 * (fails + 1) ))
  echo "$(date '+%F %T') | PROCESS | bot tat bat thuong (ma $code), khoi dong lai sau ${delay}s" | tee -a disconnect.log
  sleep "$delay"
done
