# Build Directory

The build directory is used to house all the build files and assets for your application. 

The structure is:

* bin - Output directory
* darwin - macOS specific files
* windows - Windows specific files

## Mac

The `darwin` directory holds the bundle metadata, launcher and macOS-only icon. The `build` Go package embeds `darwin/appicon.png` for the Dock on macOS and `build/appicon.png` on other platforms. Finder uses the generated `darwin/icons.icns`.

From the repository root on a Mac with Xcode Command Line Tools installed:

```sh
wails3 build
wails3 dev
wails3 package
```

These tasks build `build/bin/DaCapo`, run a development `DaCapo.dev.app`, and package a native-architecture `DaCapo.app`. The production bundle uses the same data-directory launcher as the release package below.

For the versioned universal release ZIP, keep using:

```sh
(cd frontend && npm ci && npm run build)
bash build/darwin/package.sh 1.2.3
```

This produces `build/bin/DaCapo-v1.2.3-macOS-universal.zip` containing an Apple Silicon / Intel `DaCapo.app`. The release workflow builds and uploads the ZIP as an Actions artifact, then attaches it to the matching GitHub Release. The bundle is ad-hoc signed, not Developer ID signed or notarized.

The packaged launcher keeps relative runtime data in `~/Library/Application Support/DaCapo`. To update, quit DaCapo and replace the **whole** `.app` with the unpacked new one. Replacing the bundle does not change data in that directory. Older development builds that ran from the repository will not have their data migrated automatically. The Windows executable updater is not used on macOS.

## Windows

The `windows` directory contains the manifest and rc files used when building with `wails3 build`.
These may be customised for your application. To return these files to the default state, simply delete them and
build with `wails3 build`.

- `icon.ico` - The icon used for the application. This is used when building using `wails3 build`. If you wish to
  use a different icon, simply replace this file with your own. If it is missing, a new `icon.ico` file
  will be created using the `appicon.png` file in the build directory.
- `installer/*` - The files used to create the Windows installer. These are used when building using `wails3 build`.
- `info.json` - Application details used for Windows builds. The data here will be used by the Windows installer,
  as well as the application itself (right click the exe -> properties -> details)
- `wails.exe.manifest` - The main application manifest file.
