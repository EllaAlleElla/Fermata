# Third-party components

The Git repository contains Fermata source code, tests and documentation. It excludes Windows binaries, build caches and the local evaluation installer. The project owner has not selected a license for Fermata.

## Local Windows build

- [libmpv / mpv](https://github.com/mpv-player/mpv/blob/master/Copyright) handles playback. The bootstrap script downloads the [shinchiro build](https://github.com/shinchiro/mpv-winbuild-cmake/releases/tag/20261210) from upstream. Archive name, revision and checksum are recorded in [bootstrap.ps1](scripts/bootstrap.ps1).
- [FFmpeg and FFprobe](https://ffmpeg.org/legal.html) run as separate programs. The local installer takes them from PATH. Use a trusted distribution. The development computer used the [Gyan Windows build](https://www.gyan.dev/ffmpeg/builds/). Review the actual configuration with `ffmpeg -buildconf`.
- [Microsoft Edge WebView2](https://developer.microsoft.com/microsoft-edge/webview2/) supplies the web runtime. The local package includes WebView2Loader.dll from the Rust build. Windows must already have WebView2 Runtime.
- Other libraries include React, Radix UI, Lucide, Tailwind CSS, Tauri, rusqlite and SQLite. See [package-lock.json](package-lock.json) and [Cargo.lock](Cargo.lock) for versions. Each library retains its own license.
- Wallpaper Engine is optional and installed separately. No wallpaper projects are packaged. See the [official command reference](https://help.wallpaperengine.io/en/functionality/cli.html).

## Before distributing binaries

The unsigned local MSI is for evaluation. Review each actual binary and its build configuration, include applicable license texts and notices, and prepare the corresponding source and build materials where needed before public binary release. This inventory does not grant a license or certify compliance.
