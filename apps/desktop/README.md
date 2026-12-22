# HypeHub Desktop

HypeHub Desktop opens your team's HypeHub workspace and runs Codex or Claude Code on your computer. The app includes both clients and the chat helper. You don't need a terminal, a separate helper, or an API key for personal chat.

## Connect your account

1. Install the signed release for your computer. On macOS, unzip **HypeHub.app**, move it to Applications and open it. On Windows, run the HypeHub installer and open HypeHub from the Start menu.
2. Enter the HTTPS address of your team's HypeHub server, such as `https://hub.example.com`. Omit the dashboard path. Only use `http://localhost:5173` if the server runs on this computer. You can switch with **File → Change server**.
3. Sign in to HypeHub and open the workspace where you want to chat.
4. Open **File → AI providers** (⌘, on Mac or Ctrl+, on Windows). Choose **Sign in with ChatGPT** or **Sign in with Claude Code**. Check the server address in the confirmation dialog before continuing.
5. Complete the provider's sign-in in your browser. Return to HypeHub, wait for **Connected**, and select **Open chat**.

Use an account with access to [Codex through ChatGPT](https://developers.openai.com/codex/auth/) or [Claude Code](https://code.claude.com/docs/en/authentication). Your provider's usage limits apply. Only connect to a server you trust. Chat history and workspace information needed to answer your questions go to the provider you select.

Desktop renews your connection automatically while you're signed in to HypeHub, including when you reopen the app after a few days away. Your provider may still ask you to sign in again if your access expires or is revoked.

**Disconnect and sign out** revokes the HypeHub connection, signs the selected client out on this computer, and returns chat to the workspace provider if configured. Connecting a different device replaces the previous one. Background tasks continue to use OpenRouter.

## Startup and background chat

Starting with version 0.1.2, HypeHub registers to start at **computer sign-in** after you choose a server. By default it opens in the background. Closing the window keeps Desktop running so you can still use personal chat from a browser while this computer is awake and connected.

| Action | macOS | Windows |
| --- | --- | --- |
| Reopen the window | Click the HypeHub Dock icon or choose **Open HypeHub** in its menu bar menu | Click the HypeHub icon in the system tray, including under hidden icons |
| Change automatic startup | **File → Open at Login** | **File → Start with Windows** |
| Exit completely | **HypeHub → Quit HypeHub** or ⌘Q | **File → Quit HypeHub** or Ctrl+Q |

On either platform, clear **File → Keep Running When Window Closes** to exit when you close the window. With that option off, automatic startup opens a visible window. Both settings and **Quit HypeHub** are also available from the menu bar icon or by right-clicking the Windows tray icon. Quitting stops personal chat on this device until you open Desktop again. It preserves your saved connection and startup preference.

If startup is blocked, check **System Settings → General → Login Items & Extensions** on macOS or **Settings → Apps → Startup** on Windows. HypeHub respects changes made there. Recheck the startup option if you move the app. A Mac preview without notarization may need manual approval.

## Automatic updates

Signed releases starting with 0.1.3 check for updates at startup and every six hours, including while the window is closed. HypeHub downloads the update in the background. It installs when you quit. Closing the window with background mode enabled keeps the current version running.

Use **File → Check for Updates…** or the menu bar or tray icon to check manually. When the download is ready, choose **Restart to Update…** to apply it now. Choose **Later** to finish a chat first. HypeHub keeps your server, startup preferences and account profiles. An offline check retries on the next schedule.

**Moving from 0.1.2 or a portable preview** requires one manual install. Quit the old app from the menu bar or tray, then install the first signed release as described above. On Windows, use the installed app going forward. Confirm the startup option after switching. Portable development ZIPs have no update client.

## For administrators

Deploy the matching HypeHub web and API versions with the assistant enabled (`DISABLE_ASSISTANT` unset or `false`). If the API is hosted separately, configure the web app's API URL as usual. The confirmation dialog shows both origins. If you see a manual pairing code inside Desktop, check that you're serving the updated web build. The manual helper remains available to browser-only users.

Update the server before installing Desktop 0.1.1. If an earlier version already discarded an expired pairing, connect once in **AI providers**. The standalone terminal helper still requires manual pairing after 24 hours or when restarted.

The provider clients manage their own sign-in on the device. Desktop separates local profiles by server, HypeHub user, workspace, and provider. The server issues a one-use pairing code after login. Desktop encrypts the device reference and workspace token using the operating system's secure storage. If secure storage is unavailable, the connection lasts only until the app closes.

Each worker token lasts 24 hours. Desktop uses the signed-in member's HypeHub session to replace it before it expires or on return from sleep. The server checks the workspace membership, device and provider again and invalidates the previous token. Disconnecting, replacing the device, or removing the member prevents further renewal. Quitting stops processing requests.

Before distributing to the team, test real sign-ins on each platform and confirm compliance with [Anthropic's terms for preinstalling Claude Code](https://code.claude.com/docs/en/legal-and-compliance). The app runs the unmodified client and each member signs in individually.

### Build and host signed updates

Use Node.js 24 and pnpm with the frozen workspace lockfile. Build on each target operating system. Set `HYPEHUB_UPDATE_URL` in the build environment to a stable HTTPS directory your team controls, such as `https://downloads.example.com/hypehub`. The signed build fixes the feed independently of the selected workspace. Use a location reachable without an interactive login, for example an internal server accessible over the team VPN. Keep credentials and query parameters out of the URL.

| Build host | Signing prerequisites | Run from the repository root |
| --- | --- | --- |
| macOS | Developer ID Application identity in Keychain, Xcode tools and a notarization profile in `APPLE_KEYCHAIN_PROFILE` | `pnpm --filter @kaneo/desktop package:release darwin-arm64` |
| Windows | Authenticode signing certificate configured for electron-builder, for example through `WIN_CSC_LINK` and `WIN_CSC_KEY_PASSWORD` in the build secret store | `pnpm --filter @kaneo/desktop package:release win32-x64` |

The other supported targets are `darwin-x64` and `win32-arm64`. Keep the same app ID and signing identity across versions. The build requires code signing, checks the notarization ticket on macOS and requires the Windows publisher in the packaged updater configuration. Keep signing secrets outside the repo. See [electron-builder signing](https://www.electron.build/docs/features/code-signing/) and [automatic updates](https://www.electron.build/docs/features/auto-update/).

1. Bump the version in `apps/desktop/package.json` to a new stable version for each release. Run the desktop tests and build each supported target. The packaging commands do not publish.
2. Upload the contents of `apps/desktop/dist/releases/<version>/<target>/` to `<HYPEHUB_UPDATE_URL>/<target>/`. Keep the target directories separate. Upload the versioned installer or ZIP and its `.blockmap` first. Publish `latest-mac.yml` on macOS or `latest.yml` on Windows last. Allow byte-range requests, revalidate the manifests on every check, and retain the previous versioned files for clients still upgrading.
3. Test on an earlier signed release from the same feed. Check for updates, confirm the restart prompt, then verify the version, login item and personal chat after relaunch. Test normal quit separately. To roll back a faulty release, ship the fix with a higher version number.

## Build and test portable previews

The preview command creates an ad hoc signed Mac ZIP or an unsigned Windows ZIP for local testing. Extract the full ZIP before opening the app. Use `package:release` for the team.

Use Node.js 24, pnpm and the repository's installed dependencies. Run these commands from the repository root on a Mac with the system `tar`, `codesign` and `ditto` tools.

```sh
pnpm --filter @kaneo/desktop test
pnpm --filter @kaneo/desktop package darwin-arm64
pnpm --filter @kaneo/desktop package win32-x64
```

The package command defaults to the host platform and architecture. It also accepts `darwin-x64` and `win32-arm64`. Build macOS packages on a Mac. Windows packages can also be built on Windows with the system `tar.exe`.

The build verifies provider downloads against the SHA-512 values in [versions.json](scripts/versions.json) and writes the app and ZIP to `apps/desktop/dist/`. It packages the desktop source, chat helper, branding, licenses, and runtime dependencies. The server address is chosen on first launch.
