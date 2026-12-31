# Value Tool

Breaks a reference photo into simple steps of light and dark, for painters. A Mac app around a small web page;
the same page also runs in a browser. Photos stay on the Mac and nothing is loaded from the network.

- `web/`: the interface (`app.js`), its plain calculations (`model.js`) and the image engine (`engine.js`, runs in a worker)
- `Sources/ValueTool/`: the Mac app: window, menus, file panels and saved photos
- `Sources/ValueTool/Checks/`, `tests/`: the tests; not part of the app that ships
- `tools/icon.swift`: draws the app icon

## Build

Needs the Xcode command line tools and macOS 14.5 or later.

    ./build.sh                  # makes "Value Tool.app" here
    open "Value Tool.app"

To try the page in a browser: `python3 -m http.server 8765 --bind 127.0.0.1 --directory web`

## Test

    npm install                 # once; needs Node
    ./test.sh                   # everything, in about a minute
    npm test                    # only the unit tests
    ./test.sh grid              # one stage, without the coverage limit

Runs the unit tests, then drives a test copy of the app: its window, menus, file panels, storage and quitting, and
the same page as a browser shows it. Fails if a check fails or if any line, branch or function of our code did not run.
Photos are kept in a temporary home, never where the real app keeps them. The windows are nearly invisible, and the
Mac can be used meanwhile. [tests/FEATURES.md](tests/FEATURES.md) lists what is tested where.

GitHub runs all of this for every push to `main` and every pull request (`.github/workflows/ci.yml`).

## Mac App Store

See [appstore/README.md](appstore/README.md).
