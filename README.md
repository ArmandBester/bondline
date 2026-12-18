# Bondline

**An open-source, cross-platform 2D chemical structure editor for Linux, macOS and Windows.**

Bondline wraps the [Ketcher](https://github.com/epam/ketcher) chemistry engine in a focused desktop
shell: native file dialogs, recent documents, crash recovery, a live properties panel, image/PDF
export, printing and clipboard integration — all running offline with no backend.

| Welcome | Editor |
| --- | --- |
| ![Bondline welcome screen](docs/welcome.png) | ![Aspirin in the Bondline editor](docs/editor.png) |

## Features

- **ChemDraw-style drawing** via Ketcher 3.21.0: rings, chains, bonds, charges, stereochemistry,
  templates, reactions, atom/bond properties and structure cleanup.
- **Live properties panel**: molecular formula, molecular weight, monoisotopic and most-abundant
  mass, canonical SMILES and InChIKey, updated as you edit (toggle with `Ctrl+Alt+P`).
- **Native document lifecycle**: Save, Save As, Open, Open Recent, multi-window editing (one
  document per window, each with its own undo history) and unsaved-change prompts
  (Cancel / Don't save / Save).
- **Autosave and crash recovery**: unsaved work is snapshotted in the background. After a crash,
  drafts appear on the welcome screen with Restore and Discard actions.
- **Import and export** of chemical formats plus SVG, PNG and PDF export, printing and clipboard
  copy (structure image or SMILES).
- **Desktop integration**: application menu with keyboard shortcuts, recent files, file
  association from the command line, and a sandboxed renderer with a strict Content Security
  Policy.
- **Offline and open source**: Apache-2.0, no telemetry, no network access at runtime.

## Supported formats

| Format | Extension | Open | Save / Export | Notes |
| --- | --- | --- | --- | --- |
| Ketcher document | `.ket` | Yes | Yes | Native, lossless format (default for new documents) |
| MDL Molfile | `.mol` | Yes | Yes | V2000 / V3000 via Ketcher/Indigo |
| Structure-Data File | `.sdf` | Yes | Yes | |
| MDL Reaction | `.rxn` | Yes | Yes | Export requires a reaction arrow on the canvas |
| SMILES | `.smiles`, `.smi` | Yes | Yes | |
| InChI | `.inchi` | Yes | Yes | |
| Chemical Markup Language | `.cml` | Yes | Yes | |
| ChemDraw XML | `.cdxml` | Yes | Yes | **Beta** — best-effort conversion |
| ChemDraw binary | `.cdx` | Yes | Yes | **Beta** — best-effort conversion; stored as base64 in drafts |
| SVG image | `.svg` | — | Yes | Sanitized before writing |
| PNG image | `.png` | — | Yes | White background |
| PDF document | `.pdf` | — | Yes | Rendered from the structure image |

ChemDraw `.cdxml` and `.cdx` support is best-effort: simple structures and reactions round-trip,
but complex ChemDraw documents (special objects, custom styling, drawing fragments) may lose
fidelity. Ketcher `.ket` is the recommended format for saving work.

## Installation

Prebuilt packages are attached to GitHub Releases by the release workflow:

- **Linux**: AppImage and `.deb`
- **macOS**: `.dmg` and `.zip`
- **Windows**: NSIS installer and portable `.exe`

The builds are currently unsigned, so macOS Gatekeeper and Windows SmartScreen may ask for
confirmation on first launch.

### Build and run from source

Prerequisites: **Node.js 22.12 or newer**, npm and Git. Packaging on Linux also needs the usual
electron-builder dependencies (and `libcrypt.so.1`, e.g. `libxcrypt-compat` on Arch Linux, for
`.deb` builds).

```bash
npm install          # also fetches Ketcher 3.21.0 (checksum-verified) into src/renderer/public/ketcher/
npm run dev          # start the app in development mode with hot reload
```

Production build and preview:

```bash
npm run build        # typecheck + build main, preload and renderer into out/
npm start            # preview the production build
```

### Scripts

| Script | Purpose |
| --- | --- |
| `npm run dev` | Run the app with electron-vite in development mode |
| `npm run build` | Fetch Ketcher, typecheck and build `out/` |
| `npm start` | Preview the production build |
| `npm run typecheck` | TypeScript checks for main/preload/tests and renderer |
| `npm run test:e2e` | Playwright end-to-end tests against the built app |
| `npm run package` | Build installers for the current platform with electron-builder |
| `npm run package:linux` / `package:mac` / `package:win` | Platform-specific packaging |
| `npm run fetch:ketcher` | Download/extract the pinned Ketcher standalone build |

## Testing

End-to-end tests drive the real Electron app with Playwright, using isolated temporary profiles
and workspaces plus stubbed native dialogs. They cover the welcome screen, drawing and editing,
properties, undo/redo, zoom, properties panel, every export format, reaction handling, clipboard
and printing, recent files, multi-window unsaved-close flows, and crash recovery.

```bash
npm run build
npm run test:e2e
# On a headless Linux machine or CI:
xvfb-run -a npm run test:e2e
```

## Packaging

```bash
npm run package:linux    # AppImage + deb (on Linux)
npm run package:mac      # dmg + zip (on macOS)
npm run package:win      # NSIS installer + portable exe (on Windows)
```

Artifacts are written to `dist/`. Build each platform on its own OS; cross-compiling is not
configured. The Ketcher standalone build is bundled inside the application archive (`asar`) and
loaded through the custom `app://bondline/` protocol, so the packaged app is fully self-contained.

## Architecture

```
src/
  main/                 Electron main process
    index.ts            App lifecycle, windows, IPC, custom protocol + CSP, menu wiring
    files.ts            Atomic writes, chemical file reading, image/PDF export, printing
    menu.ts             Application menu and shortcuts
    recent.ts           Recent-documents store (userData/recent.json)
    recovery.ts         Crash-recovery snapshots (userData/recovery/<uuid>.json)
  preload/index.ts      Typed contextBridge API exposed as window.bondline
  shared/               Format registry and IPC types shared by all processes
  renderer/src/         React UI
    components/         WelcomeScreen, DocumentView, KetcherFrame, PropertiesPanel, BrandMark
  renderer/public/ketcher/  Ketcher 3.21.0 standalone build (fetched, not committed)
tests/e2e/              Playwright Electron tests and helpers
scripts/fetch-ketcher.mjs  Downloads and checksum-verifies Ketcher
```

- **Process separation**: the renderer has no Node.js access (`contextIsolation`, `sandbox`,
  `nodeIntegration: false`). All filesystem and clipboard work happens in the main process behind
  a small IPC surface; the renderer never receives arbitrary paths for writing.
- **Ketcher embedding**: Ketcher's standalone build runs in a same-origin iframe. Bondline injects
  a small CSS override to hide Ketcher's duplicate open/save/help/about controls and drives the
  editor through its public JavaScript API. One window hosts one document so undo history is never
  shared between files.
- **Conversion queue**: Ketcher's Indigo bridge can interleave responses when several conversions
  run at once, so the renderer serializes conversions and insert a short pause between them.
- **Zoom synchronization**: View → Zoom In/Out/Reset updates both the canvas and Ketcher's toolbar
  zoom indicator through Ketcher's own action store, with a fallback to the public API.
- **Crash recovery**: while a document is dirty, the renderer autosaves 900 ms after edits and
  every 20 seconds. Snapshots keep the original format, path and display name. They are removed on
  save or clean/discard close, and kept when a window dies unexpectedly. Restored windows open
  marked dirty with a "Recovered unsaved draft" notice.
- **Rendering security**: the production build is served from `app://bondline/` with a strict CSP,
  navigation and new-window handlers, and external links opened in the system browser.

### Data locations

| OS | User data directory |
| --- | --- |
| Linux | `~/.config/Bondline` |
| macOS | `~/Library/Application Support/Bondline` |
| Windows | `%APPDATA%\Bondline` |

This directory holds `recent.json` and the `recovery/` folder.

### Environment variables

- `BONDLINE_USER_DATA` — override the user data directory (used by the test suite and handy for
  portable profiles).
- `ELECTRON_RENDERER_URL` — set automatically by `electron-vite dev`; points the main process at
  the Vite dev server.

## Contributing

Issues and pull requests are welcome. Before submitting a change, run:

```bash
npm run typecheck
npm run build
xvfb-run -a npm run test:e2e   # on Linux; omit xvfb-run on a desktop session
```

## License

Bondline is released under the [Apache License 2.0](LICENSE). Ketcher 3.21.0 and EPAM Indigo are
also Apache-2.0; see [NOTICE](NOTICE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for
attribution and bundled dependencies.
