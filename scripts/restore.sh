#!/bin/sh
set -eu
exec python3 "$(dirname "$0")/recovery.py" restore "$@"
