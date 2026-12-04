#!/bin/sh
set -eu

bin_dir=$(CDPATH= cd "$(dirname "$0")" && pwd -P)
data_dir="$HOME/Library/Application Support/DaCapo"
(umask 077 && mkdir -p "$data_dir")
cd "$data_dir"
exec "$bin_dir/DaCapoBin" "$@"
