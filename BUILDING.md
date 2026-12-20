# Building GroupGravity

## Windows

Required:
- Rust + Cargo
- Node.js + npm
- Tauri CLI
- Microsoft C++ Build Tools
- WebView2 Runtime

Build the installer and portable executable:

```powershell
cd GroupGravity
npm install
npm run build
npm run tauri build
```

Output:
- NSIS installer: `src-tauri\target\release\bundle\nsis`
- MSI installer: `src-tauri\target\release\bundle\msi`
- Portable executable: `src-tauri\target\release\groupgravity.exe`

## Android

After Android Studio is installed:

1. Open SDK Manager.
2. Install Android SDK Platform 35 or newer.
3. Install Android SDK Platform-Tools and NDK.
4. Set `ANDROID_HOME` to the SDK directory.
5. Set `JAVA_HOME` to the JDK used by Android Studio.
6. Initialize Android:

```powershell
cd GroupGravity
npm run tauri android init
npm run tauri android dev
npm run tauri android build --debug
```

Universal debug APK output: `src-tauri/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk`.

### Update the Android app only

From the project directory, rebuild the debug APK without rebuilding the Windows installer:

```powershell
npm run tauri -- android build --debug --target aarch64 --split-per-abi
Copy-Item "src-tauri\gen\android\app\build\outputs\apk\arm64\debug\app-arm64-debug.apk" "release\GroupGravity-debug.apk"
```

This smaller APK is for ARM64 phones. To build for other Android architectures instead, omit `--target aarch64 --split-per-abi` and use the universal APK path above. Install the updated APK over the existing debug app (USB debugging enabled):

```powershell
adb install -r "release\GroupGravity-debug.apk"
```

The update must use the same Android application ID and debug signing key as the installed copy. `adb install -r` keeps the app's local data; do not uninstall first. If Android reports a signature mismatch, install a build signed with the matching key or uninstall the old copy (uninstalling erases its local data).

Release signing must be configured outside source code:

```powershell
$env:TAURI_ANDROID_KEYSTORE_PATH="C:\secure\groupgravity.jks"
$env:TAURI_ANDROID_KEYSTORE_PASSWORD="..."
$env:TAURI_ANDROID_KEY_PASSWORD="..."
npm run tauri android build --release
```

Do not commit passwords or keystore files.
