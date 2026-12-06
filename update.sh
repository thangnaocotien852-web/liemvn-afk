#!/usr/bin/env bash
# Cap nhat tool. Lan dau: curl -fsSL URL/update.sh | bash -s -- URL
# Cac lan sau: bash update.sh
main() {
  local url="${1:-}" tmp backup f
  [ -z "$url" ] && [ -f .update-url ] && url=$(cat .update-url)
  url="${url%/}"
  case "$url" in
    https://*) ;;
    *) echo "Thieu duong dan. Dung: bash update.sh https://..."; return 1 ;;
  esac
  if [ ! -f config.json ] && [ ! -f bot.js ]; then
    echo "Hay cd vao thu muc bot truoc (vd: cd ~/liemvn-afk)"; return 1
  fi
  tmp=$(mktemp -d) || return 1
  for f in bot.js web-viewer.js license.js license-pub.json start.sh update.sh start.bat run.bat pixel-banner.js ram-stats.js; do
    if curl -fsL "$url/$f" -o "$tmp/$f"; then
      echo "Da tai $f"
    else
      rm -f "$tmp/$f"
      case "$f" in
        bot.js|web-viewer.js|license.js|license-pub.json) echo "Khong tai duoc $f, huy cap nhat"; rm -rf "$tmp"; return 1 ;;
      esac
    fi
  done
  # file loi cu phap thi khong thay gi ca
  for f in "$tmp"/*.js; do
    node --check "$f" || { echo "File moi bi loi, huy cap nhat"; rm -rf "$tmp"; return 1; }
  done
  backup="backup/$(date +%Y%m%d-%H%M%S)"
  mkdir -p "$backup"
  for f in "$tmp"/*; do
    f=$(basename "$f")
    [ -f "$f" ] && cp "$f" "$backup/"
    mv "$tmp/$f" "./$f"
  done
  rm -rf "$tmp"
  echo "$url" > .update-url
  echo "Cap nhat xong. Ban cu nam trong $backup. Hay tat bot (Ctrl+C) va chay lai."
}
main "$@"
