<div align="center">
  <img src="docs/groupgravity-banner.svg" alt="GroupGravity — Find the common ground" width="100%">
  <br>
  <p>
    <strong>Stop negotiating. Find the common ground.</strong><br>
    A Rust-powered group planner for Windows and Android.
  </p>
  <p>
    <img alt="Tauri 2" src="https://img.shields.io/badge/Tauri-2-24C8DB?style=flat-square&logo=tauri&logoColor=white">
    <img alt="Rust" src="https://img.shields.io/badge/Backend-Rust-B7410E?style=flat-square&logo=rust&logoColor=white">
    <img alt="TypeScript" src="https://img.shields.io/badge/Frontend-TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white">
    <img alt="Platforms: Windows and Android" src="https://img.shields.io/badge/Platforms-Windows%20%7C%20Android-7856D7?style=flat-square">
  </p>
</div>

GroupGravity helps a group organize plans around the constraints that matter to each person. Create a group, privately enter your limits, and use explainable compatibility results to guide the conversation.

> **Current status:** This is a local-first application. Accounts, groups, preferences, and group messages are stored on the device; there is no hosted account service or cross-device sync configured.

## What you can do

| | |
|---|---|
| **Create groups and plans** | Organize plans under the groups you create, without prefilled sample content. |
| **Keep preferences private** | Save budget, availability, travel limits, and deal-breakers locally. |
| **Understand compatibility** | A Rust constraint engine reports passed, failed, and unchecked constraints; deal-breakers cannot be overridden by a high score. |
| **Chat in a group** | Open a group's chat, send messages, and retain them in the local database. |
| **Plan on desktop or mobile** | Use the same TypeScript interface in the Tauri Windows app and Android app. |

## Get started

### Prerequisites

- Node.js and npm
- Rust and Cargo
- For Windows builds: Microsoft C++ Build Tools and WebView2
- For Android builds: Android Studio, Android SDK/NDK, and the Rust Android targets

See [BUILDING.md](BUILDING.md) for platform setup details.

### Run the desktop app

```powershell
npm ci
npm run tauri dev
```

To run the browser preview instead:

```powershell
npm run dev
```

The browser preview saves its local data in browser storage. Native commands and SQLite storage are available in the Tauri app.

### Build Android

```powershell
npm ci
npm run tauri -- android init
npm run tauri -- android build --debug --target aarch64 --split-per-abi
```

The ARM64 debug APK is written to `src-tauri/gen/android/app/build/outputs/apk/arm64/debug/app-arm64-debug.apk`. To rebuild only Android and install over an existing debug app, follow [the Android-only update steps](BUILDING.md#update-the-android-app-only).

## Verify

```powershell
npm run build
cargo test --manifest-path src-tauri/Cargo.toml
cargo fmt --manifest-path src-tauri/Cargo.toml -- --check
```

## How it is built

- **Interface:** TypeScript, HTML, and CSS, bundled with Vite
- **Native shell:** Tauri 2
- **Application logic:** Rust commands and a Rust constraint engine
- **Local persistence:** SQLite in the Tauri app; browser storage in preview
- **Password storage:** Argon2 password hashes

## Privacy and current limitations

- Private preference details are stored locally and are not sent to other group members by this local build.
- Group chat is device-local; it does not synchronize between different people's devices.
- Account recovery, email verification, invitations, and remote authentication need a configured service.
- The map does not show real venue locations or live user locations. No mapping provider is configured.
- The debug APK is for testing and is not a release-signed Android app.

See [RELEASE_REPORT.md](RELEASE_REPORT.md) for the latest verification notes and [BUILDING.md](BUILDING.md) for build and signing instructions.

## License

GroupGravity is available under the [MIT License](LICENSE).
