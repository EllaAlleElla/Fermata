# Fermata

Fermata is a local-first Windows music player built with Rust, Tauri 2, React and TypeScript. This is the P4 Windows build (0.4.1). [Chinese guide](README.md) · [Validation notes](docs/TESTING.md)

![Fermata library](docs/screenshots/library-empty.png)

## Try it

This repository contains source code and build scripts. See [Build](#build) for first-time setup. Close previous versions before switching builds. Back up `%LOCALAPPDATA%\io.ellaalleella.fermata` and your original media separately.

Run `dist/release-0.4.1/fermata.exe` next to the supplied DLLs. Keep FFmpeg and FFprobe on PATH. The current interface is in Chinese. Click **试用示例旋律** for the original 20-second demo, or drop audio files, videos or folders into the window. Click a song to play it. The bottom-left cover opens the player. Use the monitor icon to display a local video.

To keep playing after closing the main window, open **外观与联动 → 布局**, enable **关闭主窗口时最小化到系统托盘（全局）** and click **保存外观**. The option is off by default. Left-click the tray icon to restore the player or right-click it and choose **退出 Fermata** to save and quit.

Repeat one reuses the open audio stream. The playback engine repeats unedited local files and Bilibili audio directly unless another track is queued up next. The in-memory buffer is temporary. Long tracks may still require a network connection.

The library references your files in place. Songs may appear in several playlists with independent ordering. The playback rules dialog resolves the playback channel, visual mode and offline action separately for each song, source, active playlist and global default. A playlist can change its position in the priority order.

**歌词对轴** opens the timing editor. Import UTF-8 BCC, JSON, LRC, SRT, VTT or plain text, select a line, then press Enter in the lyric input when the line begins. Use the waveform, 50 ms controls or undo to make corrections. Choose a primary track and an optional secondary track in the editor. Both the player and the floating window follow each track’s own timestamps.

## Music projects

Choose **导入音乐 → 导入音乐工程**, drop a project, or scan a folder. FLP, ALS, RPP, CPR, AUP3, PTX, SONG and other project files are stored as references. Put a same-name audio export beside the project, for example `Mix.als` with `Mix.wav`. The player prefers WAV and FLAC. Open **待关联** to rescan or select another local recording. No DAW or plugin is launched. Review lyric and edit timings after replacing an export.

## Appearance and desktop controls

Select **Wallpaper Engine** in the background picker to read an installed wallpaper library or choose a project.json file. Compatible video and image projects use their original local assets. Scene and web wallpapers use a preview. A separate two-step confirmation can ask a running Wallpaper Engine instance to change the system desktop. Application wallpapers are excluded.

Open **外观与联动** to customize six color presets, the background, waveform, player layout, shortcuts, caption sizes and colors. Individual settings inherit from the current playlist and then global settings. Local video backgrounds require a WebView2-compatible codec. Bilibili audio mode does not load a video for the background. Use the aperture and pin buttons in the lower-left corner for the radial controller and always-on-top mode.

After connecting the optional extension, enable **字幕联动** in the desktop app. Use **联动当前页** on the first part of a known Bilibili video, or grant the optional Bilibili permission for automatic matching. The extension supports two synchronized caption layers, skip intervals, segment looping, pause at a timestamp and local listening statistics. New skip intervals are merged when you receive the extension inbox in the desktop import dialog. Use the listening report to filter desktop and browser time separately.

## Editing, queue and listening history

Click the scissors during playback. Drag a selection on the waveform or enter start and end times in seconds. Add as many skip ranges as needed. Overlapping ranges merge, and disabling skipping restores original playback. Edits are local to the track version. They leave source files, caches and lyric timing intact. Streaming tracks show a time ruler until an audio file is available.

The queue panel supports range and individual selection, play next, append, reordering, shuffle, history, looping, and saving the result as a playlist. The queue survives restart without autoplay. The sidebar listening report tracks actual desktop playback time by local date. Pauses and seeks are excluded. A play counts after one second.

**离线缓存** lists cached audio by source and size. Local files can be remuxed to audio-only MKA without re-encoding. Use **导入音乐 → 导入音频直链** for a public HTTPS audio file you have permission to save. Cache it before playing. The server must return a complete audio file with an audio MIME type and content length. Redirects, private hosts, credentials and query strings are unsupported. Clearing the cache preserves the original and your edits.

## Online features

**AI 整理 → 来源流程** lets you configure a separate title format and writable fields for local files, projects, Bilibili and audio URLs, with per-domain overrides for the latter. Request a model suggestion using a typed example or set everything manually. Inspect the proposal before saving. Bilibili follow-up requests can use a subset of description, uploader identity, profile and pinned comment. Each run requires a separate opt-in to fetch these details. Other sources share titles only. A model cannot install a custom scraper.

![Source editor](docs/screenshots/p4-recipe.png)

Import Bilibili links or BV identifiers one per line, optionally followed by a space and title. Public collection reads depend on platform access. The 0.1.1 desktop build returned 461 unique entries from the supplied collection. An earlier standalone request returned HTTP 412. Pasted collection links keep the folder ID and discard sharing parameters. The official Bilibili player runs inside a restricted WebView2 child. Use the main transport controls for pause, seek, video visibility and queue changes. Audio mode requests only the independent audio stream and closes the video view. If no separate audio is available, Fermata leaves the choice to the listener. Click the headphone button in the source column to cache a permitted track, remove the cache, or select available CC languages. The default local-first rule uses the cache on subsequent plays. The per-track limit is 512 MiB. The external browser opens only on request. The fourth playback mode stops after the current track. Associate a local media file to listen offline. The extension in `apps/extension` can copy recognized links and, on explicit request, send an accessible caption track from the video page or save it as BCC. For direct delivery or two-way control, load the unpacked extension in Edge or Chrome. Click **复制连接命令** and run the copied command once in PowerShell from this project folder. This registers the local bridge for your user account and extension ID. Run the command again after upgrading. Append `-Remove` to disconnect. No permanent registration has been applied.

AI organization is opt-in. Configure a Chat Completions-compatible endpoint, model and optional key. Use the Ollama or LM Studio shortcut to point to a locally running server. Load the model list or enter a model ID manually. Choose individual songs, the filtered list or all pending songs. The first pass sends the selected titles and identifiers. An optional second pass may include available video descriptions, uploader information and pinned comments. Check the endpoint's costs and privacy terms. Manual edits are locked by default. API tokens are kept in Windows Credential Manager. The SQLite library is under `%LOCALAPPDATA%\io.ellaalleella.fermata`. Back up original media separately.

The Ollama preset defaults to three tracks per batch and uses schema-constrained generation through the local `/api/generate` endpoint. Disable **快速整理** to use Chat Completions instead. LM Studio and custom profiles leave this option off by default.

## Build

Windows x64 requires Node.js, npm, 7-Zip, WebView2, FFmpeg and FFprobe. From PowerShell run `./scripts/bootstrap.ps1` once to prepare Rust, the GNU compiler, libmpv and project dependencies. Then run `./scripts/build.ps1`. Build caches are kept under the current user's LocalAppData directory. Run `npm test` and, after loading `./scripts/env.ps1` with dot-sourcing, `cargo test --workspace --locked`.

For the optimized build and unsigned local MSI, use 64-bit CPython 3.12 and run these commands from the project root.

```powershell
.\scripts\build.ps1 -Release
python -X utf8 scripts/package_msi.py
```

The local installer in `dist` includes the FFmpeg tools found on PATH. Verify their origin before packaging. Installation is per Windows user under `%LOCALAPPDATA%\Programs\Fermata`. Use that folder as the root for extension setup. Remove any native host registration before uninstalling from Windows Settings. Media and library data stay in place.

See [Third-party components](THIRD_PARTY.md) before sharing binaries. Video caching, arbitrary placement of controls and DAW rendering are not included. No distribution license has been selected.
