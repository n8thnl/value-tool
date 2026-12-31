#!/bin/zsh
# Runs every test and prints coverage of the web and Mac code. Fails if a test fails or coverage is below 100%.
#   ./test.sh             everything (about a minute; the test windows are nearly invisible)
#   ./test.sh photos again   only these stages of the end-to-end tests, without the coverage limit
# Needs Node and, once, `npm install`. Photos are kept in a temporary home, never where the real app keeps them.
set -uo pipefail
cd "${0:a:h}"
stages=("$@"); some=$#; (( some )) || stages=(look grid rename photos again last panels broken browser)
rm -rf coverage; mkdir -p coverage/js
[[ -d node_modules ]] || npm install --silent || exit 1
node tests/instrument.mjs coverage/web || exit 1
failed=0

(( some )) || node --test --test-reporter=dot tests/unit/*.test.mjs || failed=1

flags=(-Xswiftc -DCHECKS -Xswiftc -profile-generate -Xswiftc -profile-coverage-mapping)
swift build --scratch-path .build/tests $flags 2>&1 | grep -E "error|warning: unre|Compiling|Build" ; (( pipestatus[1] )) && exit 1
app="$PWD/coverage/Value Tool Tests.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp .build/tests/debug/ValueTool "$app/Contents/MacOS/"
cp -R coverage/web "$app/Contents/Resources/web"; cp -R tests/e2e "$app/Contents/Resources/e2e"
sed -n '/^cat > .*Info.plist/,/^EOF$/p' build.sh | sed '1d;$d' > "$app/Contents/Info.plist"
plutil -replace CFBundleIdentifier -string local.valuetool.tests "$app/Contents/Info.plist"
plutil -replace NSAppTransportSecurity -json '{"NSAllowsLocalNetworking":true}' "$app/Contents/Info.plist"
codesign --force --sign - "$app" 2>/dev/null

home="$(mktemp -d)"; trap 'kill $server 2>/dev/null; rm -rf "$home"' EXIT
port=$(( 20000 + RANDOM % 20000 )); python3 -m http.server $port --bind 127.0.0.1 --directory coverage/web >/dev/null 2>&1 & server=$!
export VALUETOOL_WEB="http://127.0.0.1:$port/"
run() {                                                # stage, home
  mkdir -p "$home/$2/Library/Application Support"
  [[ $1 == broken ]] && touch "$home/$2/Library/Application Support/Value Tool"
  CFFIXED_USER_HOME="$home/$2" LLVM_PROFILE_FILE="$PWD/coverage/$1.profraw" caffeinate -di -t 170 \
    "$app/Contents/MacOS/ValueTool" --stage $1 --out "$PWD/coverage/$1" > coverage/$1.log 2>&1 &
  local p=$!; ( sleep 170; kill $p ) 2>/dev/null &
  wait $p; pkill -P $! 2>/dev/null; kill $! 2>/dev/null
  grep -E "^FAIL|^Stage|rror:" coverage/$1.log
  grep -q "^Stage $1 passed" coverage/$1.log || { echo "Stage $1 did not pass; see coverage/$1.log"; touch coverage/failed; }
}
# "again" and "last" open the app a second and third time on what "photos" left behind; the rest have a home of their own, and run together
pids=()
( for s in photos again last; do (( $stages[(Ie)$s] )) && run $s photos; done ) & pids+=$!
for s in look grid rename panels broken browser; do (( $stages[(Ie)$s] )) && { run $s $s & pids+=$!; } done
for p in $pids; do wait $p; done 2>/dev/null
[[ -e coverage/failed ]] && failed=1
echo "$(cat coverage/*.log | grep -c '^ok') end-to-end checks passed"

mv coverage/*/js/*.json coverage/js/ 2>/dev/null
node tests/report.mjs coverage/js $([[ $failed == 0 ]] || echo --missing); web=$?
xcrun llvm-profdata merge -o coverage/swift.profdata coverage/*.profraw
llvm=(xcrun llvm-cov); bin="$app/Contents/MacOS/ValueTool"; opts=(-instr-profile coverage/swift.profdata -ignore-filename-regex '/Checks/')
$llvm export -summary-only "$bin" $opts > coverage/swift.json
$llvm show "$bin" $opts > coverage/swift.txt
node tests/report-swift.mjs coverage/swift.json; mac=$?
(( some )) && exit $failed
(( failed || web || mac )) && { echo "NOT READY"; exit 1; }
echo "All tests passed, with everything covered"
