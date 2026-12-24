# Desktop and mobile builds

The game is a web page (`web/`), so the desktop and mobile builds wrap the same `web/dist` folder. Nothing in these wrappers is installed by the repository; they are configuration only. Run the commands from `web/`. The Linux AppImage build has been run and produced a package; that package has not been launched yet. The Capacitor build has not been run.

## Release data

`npm run build` bundles the extracted data of all three versions into the build (`web/public/bundle.bin`, which is never committed), so every look and rule option is available whichever copy the player supplies; the copy is only the proof of purchase. A desktop or mobile package built this way contains that data and must not be published in the public repository.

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

The first AppImage build downloads the AppRun and linuxdeploy tools. The package ends up in `src-tauri/target/release/bundle/appimage/`, which is not committed.

## Mobile (Capacitor)

`web/capacitor.config.json` names the app and points to `dist`. With the packages `@capacitor/cli`, `@capacitor/core`, `@capacitor/android` and `@capacitor/ios` added to the project:

```
npm run build
npx cap add android
npx cap sync
npx cap open android
```

`npx cap add ios` and `npx cap open ios` do the same for iOS on a Mac. The generated `web/android/` and `web/ios/` folders are not committed.
