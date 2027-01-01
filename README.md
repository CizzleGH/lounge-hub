# Lounge Hub

A fullscreen dashboard for Windows that installs, updates, launches and uninstalls all eleven Lounge apps with a controller. Pin favorites, browse recent launches and let the background follow the selected service.

**[Download Lounge Hub for Windows x64](https://github.com/CizzleGH/lounge-hub/releases/latest/download/Lounge-Hub-Windows-x64.exe)** · [Release notes](https://github.com/CizzleGH/lounge-hub/releases/latest)

![Lounge Hub dashboard](docs/dashboard.jpg)

## Get started

1. Save the single EXE in a dedicated folder you control. You need Windows 10 or 11 x64 and the [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/).
2. Choose a service tile, review its version and download size, then select **Install**. For multiple apps, select **Manage apps** at the top or press **Y**.
3. Select an installed tile to launch it. Close that app to return to the Hub. Each service handles its own sign-in. Accounts, subscriptions and regional restrictions still apply.

## Automatic app updates

When you open the Hub, it checks GitHub for your installed apps and updates recognized older releases in the background. You can use the dashboard immediately. The Hub only installs missing apps when you ask it to.

- Stable apps stay on stable releases. Beta-only apps can receive newer betas and move to a newer stable release when available.
- If Windows locks an app, close that app and leave the Hub open. It will retry automatically. If you exit the Hub, it checks again at the next launch.
- A slim green bar under each downloading app shows its progress across All apps, Favorites and Recent. Press **Y** or **R** to see details or retry a failed download. An offline or failed check leaves your existing app in place.
- To disable automatic app updates, choose **Settings → Turn off app updates at launch**. This takes effect on subsequent launches. The Hub's own updater and each service's separate startup check are independent.

## Manage apps

![Manage apps showing Uninstall for Crunchyroll and Remove for portable copies of Disney Plus and Twitch](docs/manage.jpg)

- **Install all** downloads missing services after you confirm. **Update all** upgrades recognized older releases. Select an individual row to install or update just that service.
- The Hub prefers stable releases and identifies beta-only services before installation. The confirmation lists any betas in a batch.
- Opening the manager also checks available downloads for apps you have yet to install. Choose **Check for updates** to refresh versions. Downloads continue if you return to the dashboard. Keep the Hub running until they finish.
- Close running apps before starting manual updates. If a transfer fails, select **Retry** to check that app again. A temporary GitHub request limit may require waiting before the next check.
- The Hub checks each file's size and SHA-256 against its GitHub release before installation. Downloads are restricted to the corresponding CizzleGH Lounge project and expected Windows filename. Builds are unsigned.

Managed EXEs are stored in `%LOCALAPPDATA%\LoungeHub\Apps` and take priority over portable copies. Existing trusted EXEs alongside the Hub still work. To update a portable copy, the Hub installs a separate managed version and keeps the original file. Source builds also recognize the usual sibling project folders. Only keep trusted files in these locations.

If the manager cannot match an existing portable build to a recent release, choose **Install Hub copy** to install the published version separately. An unrecognized file inside the managed folder must be moved aside manually before reinstalling. Favorites and recent launches stay in your local Hub profile.

## Uninstall an app

Open **Manage apps** with **Y** or **R**. Highlight an installed app, move right to **Uninstall**, then confirm the app name and file. **Cancel** is selected first. If Windows is using the file, close the app and try again.

- Uninstall deletes just the selected EXE in the Hub’s Apps folder. Sign-ins, settings and favorites stay on this PC. The tile stays available to reinstall. Automatic updates skip removed apps.
- Portable copies have **Remove** and **Restore** controls. Remove stops the Hub from using the copy and leaves the file on disk. If a portable copy also exists when you uninstall a managed app, choose **Restore** to use that copy again.

## Controls

| Action | Controller | Keyboard |
| --- | --- | --- |
| Move and select | D-pad or left stick, A | Arrows, Enter |
| Back or cancel a prompt | B | Escape |
| Favorite | X | F |
| Manage apps | Y | R |
| Switch tabs | LB and RB | Page Up and Page Down |
| Settings | Menu | F10 |
| Fullscreen | Settings | F11 |

## Build

Use stable Rust for Windows MSVC with the Visual Studio C++ build tools and Windows SDK. Run `.\Build.ps1` from PowerShell. The output is `dist\Lounge-Hub-Windows-x64.exe`. The optional `-GitHubUpdates` switch enables the Hub's own stable update checks at startup. Set `LOUNGE_DISABLE_UPDATES=1` to disable automatic startup checks. Manual app management remains available. Restart the Hub to use a new Hub version.

Run `cargo test --locked --features github-updates` and `node --test tests/navigation.test.cjs` for the automated checks.

The [service logos](BRANDS.md) are embedded and work offline. This independent launcher is unaffiliated with the featured services. Their names and trademarks belong to their respective owners.
