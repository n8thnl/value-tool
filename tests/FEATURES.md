# What is tested where

End-to-end tests are in `tests/e2e/` (scripts that use the page with real mouse and key events) and
`Sources/ValueTool/Checks/Stages.swift` (the Mac parts). The name in brackets is the stage for `./test.sh <stage>`.

| Feature | Test |
| --- | --- |
| Welcome screen, example picture | look-1, browser-1 |
| Add photos: button, menu, Command-O, several at once | photos-1 (also the real open panel: `checkPanels`) |
| Add photos: drop, paste, opened from Finder, before the app has started | photos-1, again-1 |
| HEIC, JPEG, PNG, rotated phone photos, unknown extension | photos-1 |
| Files that are not pictures; damaged or missing photos | photos-1, photos-2 |
| Tones: buttons, `[` and `]`, menu, limits of 2 and 10 | look-1 |
| Tone bar and histogram sliders, their weight, limits, letting go early, Reset | look-1 |
| Highlight a tone from the bar or the picture | look-1 |
| Simplify, edges, palettes, outlines, tone spacing | look-1 |
| Advanced opens, closes and is remembered | look-1, look-2, again-1 |
| Grid: columns, rows, square cells, diagonals, labels, colours, width | grid-1 |
| Grid cells: zoom, isolate, nothing, arrow keys, Escape | grid-1 |
| Zoom and pan: wheel, pinch, drag, double-click | grid-1 |
| Narrow windows and resizing | grid-1 |
| Photos panel: resize, limits, double-click, remembered | rename-1, rename-2, again-1 |
| Dragging selects no text anywhere | rename-1 |
| Rename: list, top bar, menu, Return, Escape, double-click, long and odd names | rename-1, rename-2 |
| Switch photos; each keeps its own settings | photos-1, browser-2 |
| Export: contents, size, grid labels, file name, failure | photos-1, photos-2, rename-1, browser-1 (real save panel: `checkPanels`) |
| Delete and Undo | photos-1, browser-2 |
| Changes that can't be saved, storage that can't be read or made | photos-2, browser-2, browser-5, `checkBroken` |
| Settings from earlier versions | photos-3, unit tests |
| Light and dark, reduced motion | look-1 |
| Every menu item and shortcut is there | `checkMenus` |
| Quitting and closing the window save first, and wait at most 3 seconds | `leave`, again-1, last-1 |
| Everything is there after a restart: photos, changes, window size | again-1 |
| A crashed page comes back; the window never leaves its page | `checkCrash`, `checkPage` |
| Files on disk | `checkUnits` |
| Engine and calculations | `tests/unit/` |

## Not run for real

- The last click in the open and save panels: macOS draws those in another process. The real panels open in the real
  window, and the tests then answer them.
- Dragging a file from Finder and pasting: the page gets the same events, with real files, but not from Finder or the clipboard.
- Trackpad pinches: the page gets the same events, not from a trackpad.
- The system's own menu commands (About, Hide, Full Screen, Minimize, Zoom, Copy…) are checked to be there, not run.
