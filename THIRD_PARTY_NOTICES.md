# Third-party notices

Bondline is licensed under the [Apache License 2.0](LICENSE). It is built with the open-source
projects listed below. Full license texts for the Ketcher distribution are included in the
published application (Ketcher's JavaScript bundles ship alongside their `*.LICENSE.txt` files).

## Chemistry engine

| Component | Version | License | Home |
| --- | --- | --- | --- |
| Ketcher (standalone build, including EPAM Indigo / Indigo WASM and bundled frontend libraries) | 3.21.0 | Apache-2.0 (with bundled dependencies under their respective licenses — see Ketcher's `NOTICE` and `*.LICENSE.txt` files) | https://github.com/epam/ketcher |
| EPAM Indigo toolkit | bundled with Ketcher 3.21.0 | Apache-2.0 | https://github.com/epam/Indigo |

Ketcher is downloaded unmodified from its official GitHub release during development and
packaging (`scripts/fetch-ketcher.mjs`), and its SHA-256 checksum is verified. Bondline embeds
the standalone Ketcher web application in a desktop frame and hides a small number of its
toolbar controls with injected CSS so file handling is owned by the desktop shell.

## Runtime and UI

| Component | Version | License | Home |
| --- | --- | --- | --- |
| Electron | 45.8.1 | MIT | https://github.com/electron/electron |
| React | 19.3.1 | MIT | https://github.com/facebook/react |
| React DOM | 19.3.1 | MIT | https://github.com/facebook/react |

## Build and test tooling

| Component | Version | License | Home |
| --- | --- | --- | --- |
| electron-vite | 6.0.0 | MIT | https://github.com/alex8088/electron-vite |
| Vite | 7.3.8 | MIT | https://github.com/vitejs/vite |
| @vitejs/plugin-react | 5.2.0 | MIT | https://github.com/vitejs/vite-plugin-react |
| TypeScript | 5.9.3 | Apache-2.0 | https://github.com/microsoft/TypeScript |
| electron-builder | 26.18.0 | MIT | https://github.com/electron-userland/electron-builder |
| Playwright | 1.66.0 | Apache-2.0 | https://github.com/microsoft/playwright |
| adm-zip | 0.6.1 | MIT | https://github.com/cthackers/adm-zip |

## Fonts

Bondline uses system fonts only (no web fonts are downloaded or embedded). The interface
prefers Inter or the platform UI font for controls and Iowan Old Style / Palatino / Georgia
for display accents.
