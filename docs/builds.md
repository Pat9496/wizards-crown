# Desktop and mobile builds

The game is a web page (`web/`), so the desktop and mobile builds wrap the same `web/dist` folder. Nothing in these wrappers is installed by the repository; they are configuration only. Run the commands from `web/`. The Linux AppImage build has been run, and the package was tried by hand and looked good so far. The Android debug build has produced an APK, which has not been installed or launched on a device or emulator.

## Release data

`npm run build` bundles the extracted data of all three versions into the build (`web/public/bundle.bin`, which is never committed), so every look and rule option is available whichever copy the player supplies; the copy is only the proof of purchase. A complete bundle holds all three versions (DOS, Atari ST and C64); `npm run bundle` and `npm run build` warn when one is missing and say which. The four `goggame-*` store files of a GOG copy are left out. At start the player's own files and the bundled ones are merged file by file for DOS and disk by disk for the C64 and Atari ST, the player's own winning; if the merged set cannot be read, the bundled data alone is used and the page says so. A bundle built with fewer than three versions leaves the loops that need the missing ones unavailable. A desktop or mobile package built this way contains that data and must not be published in the public repository.

## Desktop (Tauri 2)

`web/src-tauri/` holds the configuration (`tauri.conf.json`), the Rust crate (`Cargo.toml`, `build.rs`, `src/main.rs`). It needs a Rust toolchain and the platform's Tauri prerequisites, and the Tauri command line tool:

```
npx @tauri-apps/cli@2 icon path/to/square-icon.png
npx @tauri-apps/cli@2 dev
npx @tauri-apps/cli@2 build
```

`dev` starts `npm run dev` and opens the window on port 5173; `build` runs `npm run build` and packs `web/dist` into an installer for the platform it runs on.

`icon` creates `src-tauri/icons/`, which the bundlers need, and `bundle.icon` in `tauri.conf.json` lists the files the bundlers use. The icons in the repository are generated from a plain placeholder picture (`src-tauri/icon-source.png`); replace that picture and run `icon` again for real artwork.

On Fedora, the Linux build needs these packages besides the Rust toolchain: `webkit2gtk4.1-devel`, `gtk3-devel`, `librsvg2-devel`, `libsoup3-devel`, `javascriptcoregtk4.1-devel`, `openssl-devel` and `patchelf`. To pack only an AppImage:

```
npx @tauri-apps/cli@2 build --bundles appimage
```

The desktop window uses the Tauri dialog and fs plugins (`@tauri-apps/plugin-dialog`, `@tauri-apps/plugin-fs`, `tauri-plugin-dialog`, `tauri-plugin-fs`), because the webview behind it on Linux does not offer a folder chooser for `<input webkitdirectory>`. Inside the desktop window the installer page shows a "Choose the game folder" button that opens the system folder chooser and reads the folder through the fs plugin (`web/src/ui/nativeFolder.ts`); in a browser the folder input is unchanged. `src-tauri/capabilities/default.json` grants only `dialog:allow-open`, `fs:allow-read-dir`, `fs:allow-read-file` and `fs:allow-stat`; the folder the player chooses is added to the fs scope for that run by the dialog plugin. Choosing the folder has not been tried in the desktop window yet.

The first AppImage build downloads the AppRun and linuxdeploy tools. The package ends up in `src-tauri/target/release/bundle/appimage/`, which is not committed.

## Mobile (Capacitor)

`web/capacitor.config.json` names the app and points to `dist`. The packages `@capacitor/cli`, `@capacitor/core` and `@capacitor/android` are development dependencies of `web/` (version 8: version 9 needs Node 24, and Node 22 is what this project is built with); `@capacitor/ios` is added only on a Mac:

```
npm run build
npx cap add android
npx cap sync
npx cap open android
```

`npx cap add ios` and `npx cap open ios` do the same for iOS on a Mac. The generated `web/android/` and `web/ios/` folders are not committed.

To build a debug APK from `web/android/` (the Android SDK is found through `ANDROID_HOME`):

```
export ANDROID_HOME=$HOME/Android/Sdk
./gradlew assembleDebug
```

The result is `web/android/app/build/outputs/apk/debug/app-debug.apk`. Capacitor 8 compiles its Android code for Java 21. Fedora 44 offers only JDK 25 and newer, and the Gradle 8.14 that `cap add android` generates cannot run on Java 25, so in the generated `gradle/wrapper/gradle-wrapper.properties` the distribution was changed to `gradle-9.1.0-all.zip`; that edit is lost when the folder is generated again. A debug build with this setup succeeded. The APK contains the release data bundle, so it must not be published. Its behaviour on a device has not been tried; the native folder chooser of the desktop build does not apply there.
