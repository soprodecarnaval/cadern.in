#!/bin/bash
# Packages the MuseScore plugin into _build/plugin/caderninhoFormatter-<version>.zip.
# release-plugin.yaml publishes that ZIP as a GitHub Release; /plugin links to it.
# Usage: packagePlugin.sh [expected-version]: fails if the QML declares another.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"

VERSION=$(grep -m1 'version:' plugin/caderninhoFormatter.qml | cut -d'"' -f2)
EXPECTED="${1:-}"
if [ -n "$EXPECTED" ] && [ "$EXPECTED" != "$VERSION" ]; then
  echo "plugin/caderninhoFormatter.qml declares $VERSION, expected $EXPECTED" >&2
  exit 1
fi

OUT="_build/plugin"
ZIP="caderninhoFormatter-$VERSION.zip"
STAGE="$OUT/stage"

# stage under a caderninhoFormatter/ dir so the zip extracts into that folder
rm -rf "$OUT"
mkdir -p "$STAGE/caderninhoFormatter"
cp plugin/*.qml plugin/*.js "$STAGE/caderninhoFormatter/"
(cd "$STAGE" && zip -r -X "$ROOT/$OUT/$ZIP" caderninhoFormatter)
rm -rf "$STAGE"

echo "packaged $OUT/$ZIP"
