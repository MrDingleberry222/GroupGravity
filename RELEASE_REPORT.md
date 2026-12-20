# GroupGravity Release Report

## Build status

Verified:
- Frontend TypeScript/Vite production build.
- Rust unit tests: 4 passed, including group chat persistence and membership checks.
- Windows portable executable.
- Windows NSIS installer.
- Windows MSI installer.
- Windows executable process launch.
- Android ARM64 debug APK build and package/signature verification.
- Android Rust cross-build for ARM64, ARMv7, x86, and x86_64.
- Browser flow check for empty states, group creation, persistent local chat, plan creation, and map navigation.

## Windows deliverables

See `release`:
- `GroupGravity.exe`
- `GroupGravity-Setup.exe`
- `GroupGravity.msi`

## Android deliverable

See `release`:
- `GroupGravity-debug.apk`

This is a debug APK, not a release-signed APK.

## Remaining limitations

- External account backend and email verification/reset delivery are not configured.
- Password reset UI does not claim to send email.
- Invitations require a backend or verified local invitation implementation.
- Real maps, venue data, and live location sharing are not presented as verified data.
- Account deletion is not yet implemented in native SQLite commands.
- No physical Android device/emulator launch was available during verification.

## Security and privacy notes

- Passwords use Argon2 hashing.
- Private preferences are stored in a dedicated SQLite table.
- Preference writes are membership-gated in the Rust database layer.
- No service-role keys or signing secrets are stored in source code.
- Release signing credentials must be supplied through environment variables and a protected keystore.
