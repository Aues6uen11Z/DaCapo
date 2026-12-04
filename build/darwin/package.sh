#!/usr/bin/env bash
set -euo pipefail

version=${1:?usage: bash build/darwin/package.sh VERSION [OUTPUT_DIR]}
if [[ ! $version =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[A-Za-z0-9.-]+)?(\+[A-Za-z0-9.-]+)?$ ]]; then
  echo "Invalid DaCapo version: $version" >&2
  exit 1
fi
bundle_version=${version%%[-+]*}
output_dir=${2:-build/bin}
mkdir -p "$output_dir"
output_dir=$(cd "$output_dir" && pwd -P)
root=$(cd "$(dirname "$0")/../.." && pwd -P)
cd "$root"

work_dir=$(mktemp -d "${TMPDIR:-/tmp}/dacapo-macos.XXXXXXXX")
trap 'rm -rf -- "$work_dir"' EXIT
bundle="$work_dir/DaCapo.app"
mkdir -p "$bundle/Contents/MacOS" "$bundle/Contents/Resources"
cp build/darwin/Info.plist "$bundle/Contents/Info.plist"
plutil -replace CFBundleShortVersionString -string "$bundle_version" "$bundle/Contents/Info.plist"
plutil -replace CFBundleVersion -string "$bundle_version" "$bundle/Contents/Info.plist"
cp build/darwin/icons.icns "$bundle/Contents/Resources/icons.icns"
install -m 755 build/darwin/launch.sh "$bundle/Contents/MacOS/DaCapo"

export MACOSX_DEPLOYMENT_TARGET
MACOSX_DEPLOYMENT_TARGET=$(plutil -extract LSMinimumSystemVersion raw "$bundle/Contents/Info.plist")
minimum="-mmacosx-version-min=$MACOSX_DEPLOYMENT_TARGET"
for arch in arm64 amd64; do
  CGO_CFLAGS="${CGO_CFLAGS:--O2 -g} $minimum" CGO_ENABLED=1 GOOS=darwin GOARCH=$arch \
    go build -tags production -trimpath -buildvcs=false \
    -ldflags "-s -w -extldflags=$minimum -X dacapo/backend/app.Version=$version" -o "$work_dir/DaCapo-$arch" .
done
lipo -create "$work_dir/DaCapo-arm64" "$work_dir/DaCapo-amd64" -output "$bundle/Contents/MacOS/DaCapoBin"
lipo "$bundle/Contents/MacOS/DaCapoBin" -verify_arch arm64 x86_64

codesign --force --sign - "$bundle/Contents/MacOS/DaCapoBin"
codesign --force --sign - "$bundle"
codesign --verify --deep --strict "$bundle"

artifact="DaCapo-v${version}-macOS-universal.zip"
ditto -c -k --keepParent "$bundle" "$work_dir/$artifact"
mv "$work_dir/$artifact" "$output_dir/$artifact"
if [[ -n ${GITHUB_OUTPUT:-} ]]; then
  printf 'archive=%s\n' "$output_dir/$artifact" >> "$GITHUB_OUTPUT"
fi
printf '%s\n' "$output_dir/$artifact"
