# Dauntless Forever - Linux port (unofficial)

This is a Linux port of the [Dauntless Forever](https://github.com/addison2k/DauntlessForever) launcher,
made while the official Linux version is still in the works. It is a community port: it is not from
Addison2k, and it is not affiliated with or endorsed by Phoenix Labs. Everything here is AGPL-3.0 like
the project it comes from.

**What works:** downloading both game builds straight from Epic's CDN, set-up, solo play (Ramsgate,
hunts, Training Grounds), Slayer copy between 1.6.2 and 1.14.7, Hunt Pass seasons, Events, Game Rules,
Inventory, Mods (UE4SS - experimental), "Check the game files" repair, Stop, and the launcher's own
pages (Settings, patch notes, credits...).

**Not in this port (yet):** online worlds (Infinite/Forever), Host Mode, Play online / Host with
friends, voice chat push-to-talk, and the Dauntless Revived character import. The launcher says so
where you would click them. Solo play never touches any of that.

## The short version for Pop!_OS

```bash
# 1. Wine runs the game (a Windows build). Pop!_OS / Ubuntu:
sudo apt install wine64
# (a newer Wine, 8+, is recommended: https://wiki.winehq.org/Download)

# 2. Install the launcher - either the .deb...
sudo apt install ./DauntlessForever-0.5.0-linux.1-amd64.deb
# ...or make the AppImage runnable and double-click it:
chmod +x DauntlessForever-0.5.0-linux.1-x86_64.AppImage
./DauntlessForever-0.5.0-linux.1-x86_64.AppImage

# 3. In the launcher: pick a version (1.14.7 has the most content), Download, Set up, Play.
```

Everything else the launcher needs (Node.js for the local backends, the download tool) ships inside it.
You never install Node.js yourself.

Notes:

- The game needs your GPU through Vulkan. On Pop!_OS, install the NVIDIA/AMD driver from the Pop!_Shop
  (System76 usually sets this up for you). The first start takes longer: Wine builds its shader cache
  once. Plain Wine's D3D11 translation works for many people; if the game crashes or looks wrong, put
  DXVK's `dxgi.dll` next to the game exe as `dxgi_chain.dll` (plus its `d3d11.dll` beside it) - the
  loader picks it up, exactly like on Windows (see the 1.14.7 notes in the launcher).
- Where things live: `~/.config/DauntlessForever` (the launcher's data: server files, saves, logs) and
  `~/Games` by default for the downloaded games. Every game copy (yours and the hidden server copies)
  gets its own settings folder through its own Wine prefix in the version's `winepfx` folder - your
  real Wine prefix and your normal Dauntless settings are never touched.
- The launcher's "Send my logs" and the log zips in each version's `upload` folder work as on Windows.

## If something goes wrong

1. **Set-up says Wine was not found** - install it: `sudo apt install wine64`. If you installed Wine
   from WineHQ, the launcher finds `wine`/`wine64` on your PATH; you can also force one with the
   `DF_WINE=/path/to/wine` environment variable.
2. **The game window never appears** - run the game by hand once and read what Wine says:
   ```bash
   WINEPREFIX=~/.config/DauntlessForever/versions/1.14.7/winepfx/main \
     wine ~/Games/Dauntless_1.14.7/Archon/Binaries/Win64/Dauntless-Win64-Shipping.exe -EpicPortal
   ```
   Missing 3D driver, Vulkan errors and the like show up there.
3. **The hidden server copies will not start** - same idea with the `srv` prefix and `-server
   -nullrhi -log`; the launcher's Play log names the exact command.
4. **1.6.2 set-up: "its parts could not be installed"** - the database part had to be compiled.
   `sudo apt install build-essential python3`, then run set-up again.
5. **AppImage will not start (FUSE missing)** - `sudo apt install libfuse2`, or run it extracted:
   `./DauntlessForever-*.AppImage --appimage-extract-and-run`.

## What this port changes (for developers)

The Windows launcher is unchanged where it works; the Linux side is new code beside it:

- `src/main/runner.js` runs the package scripts as **Node.js files** on Linux instead of PowerShell;
  `versions.js scriptPath()` maps `tools/foo.ps1` -> `tools/linux/foo.js` when the package ships one.
- `resources/versions/*/package/tools/linux/` - the ports of `setup.ps1`, `start.ps1`,
  `server-1147.ps1` / the 1.6.2 flow, `play-1147.ps1` / `play-162.ps1`, `stop.ps1`, plus `dfport.js`
  (Wine prefix management, /proc-based process + port handling), `ziptool.js` and `fake-game.js`.
- **Wine prefixes instead of moved profile folders**: the Windows scripts give every game copy its own
  `USERPROFILE`/`LOCALAPPDATA`; Wine recomputes those from the prefix registry, so every copy gets its
  own prefix whose profile folders symlink into the package's `home`/`srvhome*` folders. The game
  copies find the same files at the same places as on Windows.
- `tools/manifest-linux` and `src/main/bin/manifest-repair-linux.bin` - the same download/repair tool
  the Windows build uses (meszmate/manifest + this repo's patches), built natively for Linux with Go.
  The 1.6.2 game servers are started by its deploy backend through `data/gameserver.sh`, a wrapper the
  set-up writes, so that backend needed no changes at all.
- Package and launcher self-updates from the project's servers are switched off in this build (its
  server-file updates carry the Windows scripts); the launcher says so in Settings. When the official
  Linux version arrives, just install that one.

Build it yourself (Node.js 18+ and network access):

```bash
npm install
npm run dist:linux        # dist/DauntlessForever-<version>-x86_64.AppImage + .deb
```

Test the whole flow without Wine or the game (what CI should run someday):

```bash
DF_FAKE_GAME=1 node <data dir>/versions/1.14.7/tools/linux/setup.js
DF_FAKE_GAME=1 node <data dir>/versions/1.14.7/tools/linux/start.js
```

`DF_FAKE_GAME=1` swaps the game exe for `tools/linux/fake-game.js`, which fakes the loader's
"LISTENING on UDP port" log lines and the 1.6.2 deploy's readiness file - the real backends, the
process and port handling, the hunt orchestration and the shutdown all run for real.

## Licence

AGPL-3.0-only, like Dauntless Forever. The Linux additions carry the same licence; keep the copyright
notices. Wine, DXVK, Node.js and the manifest tool keep their own licences (MIT for the manifest tool,
see `resources/tools/README.txt`).
