#!/usr/bin/env bash
# 在负载发生器终端执行，只读 cgroup v2；同一次负载前、后各执行一次。
set -euo pipefail
[[ $# == 3 ]] || { echo "用法: bash perf/box-evidence.sh API_PID PG_PID PROXY_PID"; exit 2; }
group_for() {
  [[ "$1" =~ ^[1-9][0-9]*$ ]] || return 2
  sed -n 's/^0:://p' "/proc/$1/cgroup"
}
scope=$(group_for "$1")
[[ -n "$scope" && "$scope" != / && "$(group_for "$2")" == "$scope" && "$(group_for "$3")" == "$scope" &&
   "$(group_for "$$")" != "$scope" && "$(group_for "$$")" != "$scope/"* ]] || {
  echo "API、PG、反代必须在同一非根 cgroup；负载发生器必须在组外"; exit 2;
}
root="/sys/fs/cgroup$scope"
read -r quota period < "$root/cpu.max"
read -r memory < "$root/memory.max"
read -r swap < "$root/memory.swap.max"
[[ "$quota" =~ ^[0-9]+$ && "$period" =~ ^[1-9][0-9]*$ && "$memory" =~ ^[0-9]+$ &&
  "$swap" == 0 && "$quota" -le $((2 * period)) && "$memory" -le 2147483648 ]] || {
  echo "缺少不超过 2 核、2 GiB、禁 swap 的硬限制"; exit 2;
}
printf 'sha=%s\napi_pid=%s\npg_pid=%s\nproxy_pid=%s\ncgroup=%s\nutc=%s\n' "$(git rev-parse HEAD)" "$1" "$2" "$3" "$scope" "$(date -u +%FT%TZ)"
for file in cpu.max cpu.stat memory.max memory.swap.max memory.current memory.peak memory.events; do
  printf '\n[%s]\n' "$file"
  cat "$root/$file"
done
