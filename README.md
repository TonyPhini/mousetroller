<p align="center">
  <img src="docs/img/banner.png" alt="MouseTroller: keyboard, trackpad, mouse, gamepad and remote for your computer, drawn one pixel at a time" width="100%">
</p>

# MouseTroller

[![Android APK](https://img.shields.io/github/v/release/TonyPhini/mousetroller?include_prereleases&label=Android%20APK&color=e3001b)](https://github.com/TonyPhini/mousetroller/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-black.svg)](LICENSE)
![Works with Linux and macOS](https://img.shields.io/badge/computer-Linux%20·%20macOS-lightgrey.svg)

*English · [Italiano](README.it.md) · [Download the Android app](https://github.com/TonyPhini/mousetroller/releases)*

MouseTroller turns a tablet or a phone into the keyboard, trackpad, mouse, gamepad and remote of your
computer. A small Rust program on the computer creates real virtual devices, so the system and the
games see a touchpad, a keyboard and a controller, not a remote-desktop app.

> **Status, December 2026.** Since 0.9.0 MouseTroller is a **native Android app that connects over Bluetooth**: pair
> the tablet with the computer once, open the app, type. No QR code, no network. The app controls **Linux**
> computers and, over Bluetooth too and without Wi-Fi, any TV that accepts a Bluetooth keyboard. The web page of the earlier versions is still there, for iPhones and for the Mac.

## The keyboard

Round keys, Italian layout, one keyboard for each kind of computer: white letters for Linux, black for the Mac.

<p align="center">
  <img src="docs/img/keyboard-linux.png" alt="Linux keyboard: white letter keys, black modifiers, a red column on the right" width="49%">
  <img src="docs/img/keyboard-mac.png" alt="Mac keyboard: black letter keys, white modifiers with fn, ctrl, opt and cmd" width="49%">
</p>

## Everything else

<p align="center">
  <img src="docs/img/gamepad-1.png" alt="Gamepad with two offset sticks" width="32%">
  <img src="docs/img/gamepad-2.png" alt="Gamepad with two symmetrical sticks" width="32%">
  <img src="docs/img/gamepad-3.png" alt="Gamepad without sticks" width="32%">
</p>
<p align="center">
  <img src="docs/img/portrait.png" alt="Upright: trackpad above, compact keyboard below" width="23%">
  &nbsp;
  <img src="docs/img/remote.png" alt="Remote with arrows, OK, pointer area and volume" width="23%">
  &nbsp;
  <img src="docs/img/remote-night.png" alt="The remote in night mode, with inverted colours" width="23%">
  &nbsp;
  <img src="docs/img/tv.png" alt="TV remote: power, source, arrows, swipe area, volume, channels and coloured keys" width="23%">
</p>

| | What it does |
|---|---|
| **Trackpad** | The whole screen is glass. It sends the real position of every finger; on Linux the desktop's own gestures do the rest |
| **Keyboard** | Sticky and lockable modifiers, F1–F12, media keys, accented letters |
| **Mouse** | Two buttons and a wheel that scrolls with inertia |
| **Gamepad** | Eight layouts. Linux sees an Xbox 360 controller, with rumble; on the Mac the buttons become keys |
| **Remote** | Arrows, OK, volume, and a pointer you can aim with the gyroscope |
| **TV remote** | App only, no computer needed. Over Bluetooth, without Wi-Fi: Samsung, Google TV, Android TV, Fire TV, LG, Apple TV and others that accept a Bluetooth keyboard. Samsung TVs also have the Wi-Fi route, which adds the pointer and the list of apps |
| **Two computers** | Web page only. Two keys above the keyboard switch from one to the other |

The interface is in Italian for now.

## What works and what does not, yet

| | State |
|---|---|
| Android app over Bluetooth, with a Linux computer (0.9.0) | New. Tested in the emulator over a simulated link as slow as the real one, and against BlueZ on Pop!_OS; connected once from a real Galaxy Tab Active3 |
| Delay | On a Galaxy Tab Active3 a key press takes 55 ms there and back (measured with 0.7.0). Bluetooth carries only about 35 messages per second, so the app groups the finger positions and the computer plays them back at their own pace |
| Android app with a Mac or Windows | Not supported yet. On the Mac there is the web page |
| Web page | Works on Linux (Pop!_OS, COSMIC) and macOS. Checked with automated tests and simulated fingers; not yet used daily on a real phone |
| TV remote over Bluetooth (0.10.0) | New. Every key is tested on the Android emulator against a simulated TV that pairs over Bluetooth; not yet on a real TV. The codes come from [Samsung's table](https://developer.samsung.com/smarttv/develop/faq/user-interaction.html) and from [Unfolded Circle's tests on real devices](https://unfoldedcircle.github.io/core-api/print.html). Fire TV and the other brands get the standard codes: some keys may do nothing |
| TV remote over Wi-Fi | Samsung only, roughly 2016 and later. Tested against a simulated TV |

## Try it

### Android app with a Linux computer

You need Android 12 or later, a Linux computer with Bluetooth, and [Rust](https://rustup.rs) to compile the program.

1. On the computer: `ricevitore/installa_linux.sh`. No root; it starts by itself at every login. `/dev/uinput` must be writable: Steam and Sunshine install the rule for it.
2. Pair the tablet with the computer from the usual Bluetooth settings.
3. Install the APK from the [releases](https://github.com/TonyPhini/mousetroller/releases), open it and allow **Nearby devices**. The keyboard appears; tap **MouseTroller**, top left, for everything else.

The computer needs version 0.9.0 or later too.

### Android app: TV remote

No Wi-Fi needed: to the TV, the tablet is a Bluetooth keyboard.

1. Choose **TV** from the menu, then **Abbina una TV** (pair a TV) and the brand. Android asks whether the tablet may be visible: **Allow**.
2. On the TV, with its own remote, open the setting that adds a Bluetooth keyboard and pick the tablet. The app says where it is for each brand; on a 2017 Samsung it is Settings → General → External Device Manager → Keyboard Manager → Add Bluetooth Keyboard.
3. This is done once per TV. The app remembers them all and connects to the one that is on.

What it cannot do: switch on TVs that turn their Bluetooth off in standby (many Samsungs), show a pointer, or control TVs without Bluetooth, which need an infrared remote.

With a Samsung TV on the same Wi-Fi network you can pick **TV Samsung: passa al Wi-Fi** in the menu, then **Allow** on the TV.
The app remembers the TV's certificate and refuses to connect if it changes.

### Web page, without the app

You need [Rust](https://rustup.rs), and the phone on the same network as the computer.

- **Linux:** `ricevitore/installa_linux.sh`, then `mousetroller codice` to see the QR code.
- **macOS:** double-click `Avvia_MouseTroller.command`, then allow Terminal under Privacy & Security → Accessibility.

Scan the QR code with the phone's camera. The full guide, in Italian, is in [ricevitore/LEGGIMI.md](ricevitore/LEGGIMI.md).

## Security

Whoever controls the keyboard controls the computer. Over Bluetooth only paired devices can connect, and the link
is encrypted: pair only devices you trust, and remove the ones you no longer use. On the web page every message is encrypted and
authenticated with the key contained in the QR code: treat that link like a password. The encryption in the page is
written by hand and has not been reviewed by anyone else, so use it on networks you trust.

## Build the app

JDK 17 and Android SDK 36, no external libraries:

```sh
cd android
./gradlew assembleDebug
```

| Folder | Contents |
|---|---|
| `ricevitore/` | The computer program, in Rust, with the web page inside |
| `android/` | The Android app, in Kotlin |
| `android/prove/` | Emulator tests, with a simulated computer link and simulated TVs, over Bluetooth and Wi-Fi |

Issues and pull requests are welcome, in English or Italian.

## License

[MIT](LICENSE). The Jersey 10 and VT323 typefaces are under the SIL Open Font License 1.1, included next to the fonts.

Console, TV and product names belong to their owners and are used only to describe button layouts and compatibility.
MouseTroller is not affiliated with, or endorsed by, any of them.
