# Lounge Hub

A fullscreen Windows dashboard for launching Lounge apps with a controller. The top bar switches between All apps, Favorites and Recent. Select a tile to open the app, or use the star to pin it. The backdrop follows the selected service, with a fixed color available in Settings.

[Download Lounge Hub for Windows x64](https://github.com/CizzleGH/lounge-hub/releases/tag/v0.1.0-beta.1)

![Lounge Hub with all eleven app tiles](docs/dashboard.jpg)

The service logos are embedded in the EXE and work offline. See [artwork sources](BRANDS.md) for details.

## Setup

1. Save Lounge-Hub-Windows-x64.exe in a dedicated folder you control.
2. Place your trusted Lounge release EXEs beside it, retaining their original filenames. Open an uninstalled tile and choose **View releases on GitHub** to find the app's release page. Confirm the source before downloading.
3. Press **Y** or **R** to rescan. The Hub also checks for apps when its window regains focus.

Windows 10 or 11 x64 and [Microsoft Edge WebView2](https://developer.microsoft.com/microsoft-edge/webview2/) are required. A source checkout also detects the standard sibling project folders with their dist directories. App discovery is based on filenames, so keep the Hub in a private folder and only place trusted programs there. No games, subscriptions or media are included.

## Controls

| Action | Controller | Keyboard |
| --- | --- | --- |
| Move and select | D-pad or left stick, A | Arrows, Enter |
| Back | B | Escape |
| Favorite | X | F |
| Rescan | Y | R |
| Switch tabs | LB and RB | Page Up and Page Down |
| Settings | Menu | F10 |
| Fullscreen | Settings | F11 |

The Hub launches each app as its own process. Close the app to return to the Hub. It keeps recent launches, favorites and appearance preferences locally under %LOCALAPPDATA%\LoungeHub. It never needs a streaming account. Each service handles its own login and updates.

## Build

Use stable Rust for Windows MSVC with the Visual Studio C++ build tools and Windows SDK. Run .\Build.ps1 from PowerShell. The output is dist\Lounge-Hub-Windows-x64.exe. The optional -GitHubUpdates switch enables stable release checks at startup. Set LOUNGE_DISABLE_UPDATES=1 to disable checks. The updater verifies the EXE size and SHA-256 from GitHub before installation on the next restart.

Run cargo test --locked --features github-updates for the launcher and updater checks, and node --test tests/navigation.test.cjs for the navigation tests.

This independent launcher is unaffiliated with the featured services. Their names and trademarks belong to their respective owners.
