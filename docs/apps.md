# The iPhone and Android apps

Both apps carry the whole game and need no network, no account and no server. What they add to the web page:

- **Tilt that is always there.** They read the phone's own motion sensor, with nothing to allow.
- **A screen that stays put.** The phone cannot flip over in a steep bank while you fly.
- **Vibration** for birds, wheels, water and the flap lever, on iPhone too.
- **Sound with the ring switch off.**

Every release carries both files: `Unable-X.Y.Z.apk` and `Unable-X.Y.Z-unsigned.ipa`.

## Android

Android 10 or later, with an up to date Android System WebView (Chrome 100 or later).

Download the APK from [Releases](https://github.com/au12/Unable/releases) on the phone and open it. Android asks once whether your browser may install apps.

An APK signed with a throwaway key cannot update an installed copy. The release notes say when that is the case. Uninstall the old one first; your scores go with it.

## iPhone and iPad

iOS 17 or later.

- **TestFlight**, once the owner has set it up.
- **Sideloading:** sign the `-unsigned.ipa` with your own Apple ID, for example with AltStore or Sideloadly.
- **From source**, on a Mac with Xcode:
  ```sh
  npm ci && npm run build
  apps/ios/tools/web.sh && apps/ios/tools/generate.sh
  open apps/ios/Unable.xcodeproj
  ```
  Choose your team under Signing, plug in the phone, and press Run.

## For whoever makes the releases

The workflows build and test both apps without any secret. These make the builds updatable and send the iPhone app to TestFlight. The names are the same as in au12's other apps.

| Secret | For |
|---|---|
| `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` | An APK that updates the one before it |
| `APPLE_TEAM_ID`, `APPLE_API_KEY_ID`, `APPLE_API_ISSUER_ID`, `APPLE_API_KEY_P8` | Signing by Apple's cloud certificate and the TestFlight upload. The key needs the Admin role. |

TestFlight also needs an app record in App Store Connect with the bundle ID `com.au12.unable`, and at least one iPhone or iPad registered with the team.

## How they are made

The game is the web build, shown by the system's own web view from files inside the app. The apps are a few hundred lines each: [`apps/ios/Unable/Sources`](../apps/ios/Unable/Sources) and [`apps/android/app/src/main`](../apps/android/app/src/main). The page asks them for four things (`src/native/host.ts`): vibrate, keep the screen on, share a file, and "I'm up". They tell the page which way is up, many times a second, and when to pause.

If the phone takes the web view's memory back while you are away, the game starts again when you return. If that keeps happening while you play, the app asks before trying a sixth time.
