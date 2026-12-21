#!/usr/bin/env bash
# OrgDesk installer for macOS.
#
#   curl -fsSL https://raw.githubusercontent.com/Sahildholpuria/orgdesk/main/install.sh | bash
#
# Why this exists: OrgDesk is not code-signed with Apple (that costs
# $99/year), so a browser-downloaded .dmg triggers Gatekeeper's
# "Apple could not verify…" warning. Apps fetched with curl do not get
# macOS's quarantine flag, so installing this way opens cleanly.
# The script only downloads the official release zip from GitHub and
# copies OrgDesk.app into /Applications. Read it before running if you
# prefer: https://github.com/Sahildholpuria/orgdesk/blob/main/install.sh
set -euo pipefail

REPO="Sahildholpuria/orgdesk"

if [ "$(uname -s)" != "Darwin" ]; then
  echo "This installer is for macOS. For Windows, download the .exe from:"
  echo "  https://github.com/${REPO}/releases/latest"
  exit 1
fi

case "$(uname -m)" in
  arm64) SUFFIX="arm64-mac" ;;
  x86_64) SUFFIX="mac" ;;
  *) echo "Unsupported Mac architecture: $(uname -m)"; exit 1 ;;
esac

echo "Finding the latest OrgDesk release…"
TAG="$(curl -fsSL "https://api.github.com/repos/${REPO}/releases/latest" \
  | sed -n 's/.*"tag_name": *"\([^"]*\)".*/\1/p' | head -n 1)"
if [ -z "${TAG}" ]; then
  echo "Could not find the latest release. Check your connection and try again."
  exit 1
fi
VERSION="${TAG#v}"
ASSET="OrgDesk-${VERSION}-${SUFFIX}.zip"
URL="https://github.com/${REPO}/releases/download/${TAG}/${ASSET}"

TMP="$(mktemp -d)"
trap 'rm -rf "${TMP}"' EXIT

echo "Downloading OrgDesk ${VERSION} (${SUFFIX})…"
curl -fL --progress-bar "${URL}" -o "${TMP}/${ASSET}"
unzip -q "${TMP}/${ASSET}" -d "${TMP}"

if [ ! -d "${TMP}/OrgDesk.app" ]; then
  echo "Download did not contain OrgDesk.app — aborting."
  exit 1
fi

echo "Installing to /Applications…"
rm -rf "/Applications/OrgDesk.app" 2>/dev/null || true
if ! cp -R "${TMP}/OrgDesk.app" /Applications/ 2>/dev/null; then
  echo "Administrator permission is needed to write to /Applications."
  sudo rm -rf /Applications/OrgDesk.app
  sudo cp -R "${TMP}/OrgDesk.app" /Applications/
fi
# Belt and braces: make sure no quarantine flag survives.
xattr -dr com.apple.quarantine /Applications/OrgDesk.app 2>/dev/null || true

echo ""
echo "✓ OrgDesk ${VERSION} installed. Opening it now…"
echo "  (OrgDesk needs the Salesforce CLI: https://developer.salesforce.com/tools/salesforcecli)"
open /Applications/OrgDesk.app
