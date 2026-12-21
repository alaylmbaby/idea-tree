#!/bin/sh
# 배포 전에 실행: 스크립트 버전과 version.json 을 함께 올린다
cd "$(dirname "$0")"
V=$(date +%m%d%H%M%S)
sed -i -E "s#(config|mask|app|vote)\.js\?v=[0-9]+#\1.js?v=$V#g; s#window\.SITE_V=\"[0-9]+\"#window.SITE_V=\"$V\"#" index.html vote.html
printf '{"v":"%s"}\n' "$V" > version.json
echo "$V"
