#!/bin/zsh
# Makes the signed Mac App Store package, dist/ValueTool-<version>-<build>.pkg, to upload with Transporter.
#   ./build-appstore.sh                       needs a Mac App Store profile for the bundle ID below, saved in appstore/ or ~/Downloads
#   VERSION=1.1 BUILD=2 ./build-appstore.sh   later uploads; BUILD must go up every time
#   TEST=1 ./build-appstore.sh                a sandboxed copy to test here, under a throwaway ID, never for upload
# The everyday app is made by build.sh and isn't touched.
set -euo pipefail
cd "${0:a:h}"
BUNDLE_ID="${BUNDLE_ID:-com.n8thnl.valuetool}"            # can't change after the first upload
VERSION="${VERSION:-1.0}" BUILD="${BUILD:-1}" TEST="${TEST:-}" OUT="${OUT:-dist}"
ENTITLEMENTS="${ENTITLEMENTS:-appstore/ValueTool.entitlements}"
die() { echo "error: $*" >&2; exit 1; }
read_plist() { /usr/libexec/PlistBuddy -c "Print :$2" "$1" 2>/dev/null; }

work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT
flags=(-Xswiftc -DAPPSTORE)
if [[ -n "$TEST" ]]; then
  BUNDLE_ID="${TEST_ID:-local.valuetool.sandboxtest}" OUT="$OUT/test" flags=()
else
  # The profile ties the bundle ID to the team, and names the certificates that may sign.
  for p in appstore/*.provisionprofile(N) ~/Downloads/*.provisionprofile(Nom); do
    security cms -D -i "$p" > "$work/profile.plist" 2>/dev/null || continue
    team="$(read_plist "$work/profile.plist" TeamIdentifier:0)"
    [[ "$(read_plist "$work/profile.plist" Entitlements:com.apple.application-identifier)" == "$team.$BUNDLE_ID" ]] && { profile="$p"; break; }
  done
  [[ -n "${profile:-}" ]] || die "no Mac App Store profile for $BUNDLE_ID in appstore/ or ~/Downloads. See appstore/README.md."
  plutil -extract ProvisionedDevices raw "$work/profile.plist" >/dev/null 2>&1 && die "$profile is a development profile; the App Store needs a Mac App Store Connect one."
  expires="$(plutil -extract ExpirationDate raw "$work/profile.plist")"
  [[ "$expires" > "$(date -u +%Y-%m-%dT%H:%M:%SZ)" ]] || die "$profile expired on $expires."
  # A signing certificate that is both in the keychain and in the profile
  for (( i = 0; ; i++ )); do
    plutil -extract DeveloperCertificates.$i raw "$work/profile.plist" > "$work/cert" 2>/dev/null || break
    sha="$(base64 -D < "$work/cert" | shasum | cut -d' ' -f1 | tr a-f A-F)"
    security find-identity -v -p codesigning | grep -q "$sha" && { signer="$sha"; break; }
  done
  [[ -n "${signer:-}" ]] || die "none of the certificates in $profile is in the keychain."
  installer="$(security find-identity -v | sed -nE "s/.*\"((3rd Party Mac Developer Installer|Mac Installer Distribution): .*\($team\))\".*/\1/p" | head -1)"
  [[ -n "$installer" ]] || die "no Mac Installer Distribution certificate for team $team in the keychain."
  echo "Bundle ID $BUNDLE_ID, team $team, profile $profile (until ${expires%%T*})"
fi

app="$OUT/Value Tool.app"
rm -rf "$app"; mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
for arch in arm64 x86_64; do
  swift build -c release --triple $arch-apple-macosx14.0 --scratch-path "$OUT/obj" ${flags[@]}
  cp "$(swift build -c release --triple $arch-apple-macosx14.0 --scratch-path "$OUT/obj" ${flags[@]} --show-bin-path)/ValueTool" "$work/$arch"
done
lipo -create "$work/arm64" "$work/x86_64" -output "$app/Contents/MacOS/ValueTool"
strip -S -x "$app/Contents/MacOS/ValueTool"                # no debug info, which holds paths on this Mac
cp -R web "$app/Contents/Resources/web"
cp appstore/PrivacyInfo.xcprivacy "$app/Contents/Resources/"
swift tools/icon.swift "$work/AppIcon.iconset"
iconutil -c icns "$work/AppIcon.iconset" -o "$app/Contents/Resources/AppIcon.icns"

# The everyday Info.plist, plus what the store needs
plist="$app/Contents/Info.plist"
sed -n '/^cat > .*Info.plist/,/^EOF$/p' build.sh | sed '1d;$d' > "$plist"
set_key() { plutil -replace "$1" "-$2" "$3" "$plist"; }
set_key CFBundleIdentifier string "$BUNDLE_ID"
set_key CFBundleShortVersionString string "$VERSION"
set_key CFBundleVersion string "$BUILD"
set_key CFBundleDisplayName string "Value Tool"
set_key CFBundleInfoDictionaryVersion string "6.0"
set_key CFBundleDevelopmentRegion string en
set_key CFBundleSupportedPlatforms json '["MacOSX"]'
set_key NSPrincipalClass string NSApplication
set_key NSHumanReadableCopyright string "© $(date +%Y) n8thnl"
set_key ITSAppUsesNonExemptEncryption bool NO              # the app has no encryption of its own
plutil -lint -s "$plist"

if [[ -n "$TEST" ]]; then
  xattr -cr "$app"
  codesign --force --options runtime --entitlements "$ENTITLEMENTS" --sign - "$app"
  echo "Built $PWD/$app (sandboxed, for testing here only)"; exit
fi

cp "$profile" "$app/Contents/embedded.provisionprofile"
cp "$ENTITLEMENTS" "$work/entitlements.plist"
/usr/libexec/PlistBuddy -c "Add :com.apple.application-identifier string $team.$BUNDLE_ID" \
                        -c "Add :com.apple.developer.team-identifier string $team" "$work/entitlements.plist"
xattr -cr "$app"                                           # uploads are refused if any file is still marked as downloaded
codesign --force --options runtime --timestamp --entitlements "$work/entitlements.plist" --sign "$signer" "$app"
codesign --verify --deep --strict "$app"
pkg="$OUT/ValueTool-$VERSION-$BUILD.pkg"; rm -f "$pkg"
productbuild --component "$app" /Applications --sign "$installer" "$pkg"
pkgutil --check-signature "$pkg" | sed -n '2p;4p'
echo "Ready to upload: ${pkg:a}"
