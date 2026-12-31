# Value Tool

Breaks a reference photo into simple steps of light and dark, for painters. A Mac app around a small web page;
the same page also runs in a browser. Photos stay on the Mac and nothing is loaded from the network.

- `web/`: the interface (`app.js`) and the image engine (`engine.js`, runs in a worker)
- `Sources/ValueTool/`: the Mac app: window, menus, file panels and saved photos
- `tools/icon.swift`: draws the app icon

## Build

Needs the Xcode command line tools and macOS 14.5 or later.

    ./build.sh                  # makes "Value Tool.app" here
    open "Value Tool.app"

To try the page in a browser: `python3 -m http.server 8765 --bind 127.0.0.1 --directory web`

## Test

    "Value Tool.app/Contents/MacOS/ValueTool" --check /tmp/value-tool-check

This drives the real page in the app's own web view with throwaway storage.

## Mac App Store

See [appstore/README.md](appstore/README.md).
