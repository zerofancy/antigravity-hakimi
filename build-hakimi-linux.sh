#!/usr/bin/env bash
# 哈基米 Linux 桌面客户端构建 / 安装入口
#
#   bash ./build-hakimi-linux.sh                 # 拉取官方最新 x64 AppImage -> 补丁 -> 安装到 ~/.local
#   bash ./build-hakimi-linux.sh --no-install    # 仅构建（staging）
#   bash ./build-hakimi-linux.sh --local <path>  # 使用本地 AppImage / 已解包 AppDir
#   bash ./build-hakimi-linux.sh --appimage-out ~/哈基米.AppImage
#   bash ./build-hakimi-linux.sh --help          # 查看全部参数
#
# 说明：
# - 仅支持 Linux x86-64（官方未发布 arm64 Linux 桌面端）；
# - 不会修改官方安装目录（/opt/Antigravity*、/usr/share/antigravity* 等）；
# - 安装目标默认为 ~/.local/opt/antigravity-hakimi，并生成 ~/.local/bin/hakimi 与应用菜单入口。
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [[ "$(uname -s)" != "Linux" ]]; then
  echo "build-hakimi-linux.sh 仅支持 Linux（当前: $(uname -s)）" >&2
  exit 1
fi

if [[ "$(uname -m)" != "x86_64" ]]; then
  echo "官方 Linux 桌面端仅发布 x86-64；当前架构 $(uname -m) 无可用底包。" >&2
  echo "可改用 CLI 解锁：bash ./build-hakimi.sh --cli-only" >&2
  exit 1
fi

for bin in node python3; do
  command -v "$bin" >/dev/null 2>&1 || { echo "缺少 $bin，请先安装。" >&2; exit 1; }
done

if ! command -v mksquashfs >/dev/null 2>&1 || ! command -v unsquashfs >/dev/null 2>&1; then
  echo "提示: 未检测到 squashfs-tools（mksquashfs/unsquashfs）。" >&2
  echo "      解包将回退到 AppImage 自带的 --appimage-extract；--appimage-out 需要 mksquashfs。" >&2
fi

exec node "$SCRIPT_DIR/scripts/linux/build-linux.js" "$@"
