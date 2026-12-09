# Studio

A personal creator-dashboard app with a clean, card-based look. Everything is editable: the app name and icon, the channel or store name and picture, fonts, currency, app size, stats, labels, status icons, comments and videos.

The whole app is one page, `web/index.html`. The Android and iOS apps are thin native shells around it.

## Folders

| Folder | What it is |
| --- | --- |
| `web/index.html` | The app itself (HTML, CSS and JS in one file). A browser can preview Home; protected sections require the native app. |
| `android/` | Android shell (Java WebView). `./build.sh` makes `bin/SmoreHub.apk`. |
| `ios/` | iOS shell (C on the Objective-C runtime, WKWebView). `./build.sh` makes `build/CreatorHub.ipa`. |
| `releases/` | Prebuilt `SmoreHub.apk` (Android) and `CreatorHub.ipa` (iOS, unsigned). |
| `tools/render-icons.js` | Renders the 90 iOS home-screen icons from the app's icon presets (Playwright). |

## Install

- **Android:** copy `releases/SmoreHub.apk` to the phone, open it, and allow installs from unknown sources.
- **iPhone:** open `releases/CreatorHub.ipa` in Sideloadly, sign with your Apple ID, then trust the profile under Settings → General → VPN & Device Management (and turn on Developer Mode on iOS 16+).

## Build

- **Android** (Ubuntu): `apt-get install aapt apksigner zipalign dalvik-exchange android-sdk-platform-23`, then `android/build.sh`. It creates a signing key (`android/smore.p12`) on first run. Keep that file to install updates over an existing install; it is git-ignored.
- **iOS** (Linux, no Xcode needed): `apt-get install clang lld-18`, then `ios/build.sh`.

The iOS build also runs on Windows with LLVM Clang and `ld64.lld.exe`: `python ios/build.py --clang C:/LLVM/bin/clang.exe --linker C:/LLVM/bin/ld64.lld.exe`. Use this build entry point rather than a different compiler's automatic linker. It validates the arm64 device executable before packaging, including 16 KiB segment layout, the system-default stack, and the native frameworks. TAPI stubs use LF line endings on every platform.

After editing `web/index.html`, rebuild both shells so the apps get the change.

## Security, profiles and live subscribers

- Settings, Content, Analytics, Community, Earn and sheets require a fresh device unlock. iOS uses LocalAuthentication with Face ID/Touch ID and device-passcode fallback. Android uses the system credential-confirmation screen. Cancelling, missing device credentials, or unavailable native authentication keeps the destination closed. Home stays available.
- Returning from the background relocks the app to Home. Native wrappers conceal protected content in the app switcher. These are navigation access controls; profile storage is not an encrypted vault.
- Settings → Profiles lets you add a blank profile, duplicate, rename, save, load and delete. A complete profile includes dashboard edits, statistics, pictures, videos, comments, currency, appearance and live-growth settings. Changes autosave before switching; a storage failure prevents a switch. Deletion requires confirmation and the final profile cannot be deleted. Reset affects only the active profile. Existing installations migrate their current data into the first profile.
- Live subscriber growth is a simulation, enabled by default at +1 every 5 seconds. Settings lets you turn it off or change the amount and interval. Only the visible, active profile grows; there is no offline/background catch-up and no connection to real YouTube statistics.

## Branding

The phone display name is `Studio` on Android and iOS, with a saturated red version of the supplied icon in `branding/app-icon.png`. Saved in-app custom names and pictures are preserved; the previous default name and image migrate to the new defaults.

To resize a replacement icon for both platforms, install Pillow (`python -m pip install Pillow`) and run `python tools/prepare-branding.py`. The alternate-icon renderer leaves these primary icons alone. The default in-app image is embedded in `web/index.html` so both native packages can load it offline; update that default too when replacing the image. Existing saved in-app customizations remain intact.

The refreshed iOS IPA still needs signing with Sideloadly. Install it over the existing app using the same Apple Account and bundle identifier to retain data. The Android APK reuses the local key used for the previous temporary-branding build (`android/smore.p12`, git-ignored). Installations signed with an older, different key cannot be updated in place. Uninstalling removes saved settings and profiles.

## Validation

Install test dependencies with `npm ci`, then `npx playwright install chromium` and `npm test`. To use an installed Chrome instead, set `PLAYWRIGHT_CHANNEL=chrome`.

Browser integration tests mock the native authentication result and cover cancellation, stale replies, direct-route blocking, each protected tab, profile isolation, pictures, duplication, reset, deletion, persistence, storage failures, legacy migration and live-rate controls. Native wrappers compile and packages are checked separately. Face ID/passcode prompts and app-switcher privacy still require a physical-device check after sideloading; they cannot be exercised by the browser tests.
