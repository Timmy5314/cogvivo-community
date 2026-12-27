<div align="center">

<img src="og.png" width="88" alt="Cogvivo logo">

# Cogvivo™: the real-life challenge app

**Stop scrolling. Collect the world for real.**

A free social app for real-life photo and video challenges, camera games you play with your face, and travel badges for 198 countries and 150 famous landmarks. In 31 languages.

[![Play free at cogvivo.com](https://img.shields.io/badge/Play_free-cogvivo.com-FF3B5C?style=for-the-badge)](https://cogvivo.com)
[![Try the camera games](https://img.shields.io/badge/Try-the_camera_games-8B7CFF?style=for-the-badge)](https://timmy5314.github.io/cogvivo-community/play/)
[![Good first issues](https://img.shields.io/github/issues/Timmy5314/cogvivo-community/good%20first%20issue?style=for-the-badge&label=good%20first%20issues&color=2EC4B6)](https://github.com/Timmy5314/cogvivo-community/labels/good%20first%20issue)

[![Camera games tests](https://github.com/Timmy5314/cogvivo-community/actions/workflows/camera-games.yml/badge.svg)](https://github.com/Timmy5314/cogvivo-community/actions/workflows/camera-games.yml)
[![31 languages](https://img.shields.io/badge/languages-31-2EC4B6)](translations/)

<a href="https://timmy5314.github.io/cogvivo-community/play/"><img src="media/camera-games-demo.gif" width="300" alt="Camera games: catching sweets with your mouth, dodging lasers, blowing up a balloon with your cheeks and a space battle"></a>

*Real camera games from the app, playable in your browser. [Try them →](https://timmy5314.github.io/cogvivo-community/play/)*

**Get Cogvivo**

<a href="https://cogvivo.com"><img src="https://img.shields.io/badge/Android_%26_iPhone-install_from_cogvivo.com-FF3B5C?style=for-the-badge&logo=googlechrome&logoColor=white" height="40" alt="Android and iPhone: install from cogvivo.com"></a>
<a href="https://apps.microsoft.com/detail/9NDCGQZWL7PB"><img src="https://get.microsoft.com/images/en-us%20dark.svg" height="40" alt="Get it from Microsoft (Windows)"></a>
<a href="https://snapcraft.io/cogvivo"><img src="https://snapcraft.io/en/dark/install.svg" height="40" alt="Get it from the Snap Store (Linux)"></a>
<a href="https://appimage.github.io/Cogvivo/"><img src="https://docs.appimage.org/_images/download-appimage-banner.svg" height="40" alt="Download as an AppImage (Linux)"></a>

</div>

## Build Cogvivo with us

This is the public home of Cogvivo: the code you can work on, every text in 31 languages, every challenge and badge, and the place for bugs and ideas. **Whatever is merged here goes into the app**, and you can be credited on Cogvivo's thank-you page.

| | What | Start here |
|---|---|---|
| 🎮 | **Code: the camera games.** 13 party games you play with your face (TypeScript, canvas and MediaPipe, all in the browser). Make a game smoother, funnier or harder, fix a bug, or build a new one. | [Play them](https://timmy5314.github.io/cogvivo-community/play/) · [Run the code in 2 minutes](packages/camera-games/README.md#run-it-in-2-minutes) |
| 🎭 | **Lenses.** Make a face lens or lens game for the Cogvivo camera in Lens Studio (free). An empty lens is ready to open. | [Build a lens](lenses/README.md) |
| 🌍 | **Translate.** Improve your language or add a new one. No coding needed. | [`translations/`](translations/README.md) |
| 🐞 | **Bugs.** Something in the app or a game doesn't work right. | [Open an issue](https://github.com/Timmy5314/cogvivo-community/issues/new/choose) |
| 💡 | **Ideas.** A challenge, a place, a game or a feature. | [Discussions](https://github.com/Timmy5314/cogvivo-community/discussions) |
| 🔒 | **Security.** Report it privately, never in a public issue. | [SECURITY.md](SECURITY.md) |

New here? Pick an issue labelled [`good first issue`](https://github.com/Timmy5314/cogvivo-community/labels/good%20first%20issue) and read [CONTRIBUTING.md](CONTRIBUTING.md).

### The camera games in 30 seconds

```sh
git clone https://github.com/Timmy5314/cogvivo-community.git
cd cogvivo-community/packages/camera-games
npm install
npm run dev
```

Pick a game and play it with your camera, or with your mouse if you have no camera. Change a game in `src/games/`, and the playground reloads. `npm test` plays every game from start to finish. [How the games work →](packages/camera-games/README.md#how-it-works)

## What is Cogvivo?

Cogvivo is a free social app where you **do** things instead of only watching them.

- **Real-life challenges.** Film yourself doing a challenge and post it. Other players give your attempt 0 to 5 stars. Challenge a friend, or a random player, to a duel.
- **Camera games.** Duel with your face: catch sweets with your mouth, fly with your eyebrows, dodge lasers, play Red light, green light. Live or against a recording.
- **Monuments and places.** Visit a monument and add it to your collection. Add a place that is not on the map yet and it says *discovered by you*.
- **Country and landmark badges.** Every country has its own badge and five lifelong challenges. The Eiffel Tower, the Great Wall of China, Machu Picchu and 147 more places each have a unique badge.
- **Your own buddy.** Every player gets a unique little creature. It eats, sleeps, plays and grows when you come back, and joins in with everything you do.
- **Everywhere.** Free on [cogvivo.com](https://cogvivo.com), installable as an app on any phone, and on your [Windows or Linux desktop](https://cogvivo.com/pc). In 31 languages.

## What is in this repository

Everything public about Cogvivo lives here, in one place.

| Folder | What | Updated |
|---|---|---|
| [`packages/camera-games/`](packages/camera-games/) | The camera games: code, tests and the playground | By you (pull requests) and from the app |
| [`play/`](https://timmy5314.github.io/cogvivo-community/play/) | The playground, built and online | Automatically |
| [`lenses/`](lenses/README.md) | An empty starter lens for Lens Studio, and lenses from the community | By you (pull requests) |
| [`translations/`](translations/README.md) | Every app text in 31 languages | By you and from the app |
| [`challenges/`](challenges/README.md) | [239 challenges](challenges/README.md), [duels](challenges/duels.md) and [198 countries](challenges/countries/README.md) | From the app |
| [`badges/`](https://timmy5314.github.io/cogvivo-community/) | The badge gallery: [achievements](https://timmy5314.github.io/cogvivo-community/badges/), [countries](https://timmy5314.github.io/cogvivo-community/countries/), [landmarks](https://timmy5314.github.io/cogvivo-community/landmarks/) | From the app |
| [`HOW-IT-WORKS.md`](HOW-IT-WORKS.md) | How Cogvivo is built | |

The rest of the app (server, database, accounts, moderation and the place catalogue) stays private. That keeps players' data safe, and it is why you can't copy the whole app from here.

## Play in your language

[English](https://cogvivo.com/en) · [Nederlands](https://cogvivo.com/nl) · [Deutsch](https://cogvivo.com/de) · [Français](https://cogvivo.com/fr) · [Español](https://cogvivo.com/es) · [Português](https://cogvivo.com/pt) · [Italiano](https://cogvivo.com/it) · [Polski](https://cogvivo.com/pl) · [Türkçe](https://cogvivo.com/tr) · [العربية](https://cogvivo.com/ar) · [Bahasa Indonesia](https://cogvivo.com/id) · [日本語](https://cogvivo.com/ja) · [and 19 more](translations/README.md)

---

**Created by [Tim Wijnands](https://github.com/Timmy5314).** See [AUTHORSHIP.md](AUTHORSHIP.md) for the dated proof.

© 2026 Tim Wijnands. Cogvivo™ and all names, texts, code, challenges, badges and designs here are protected. You can view them, run them and improve them here, but you can't copy or reuse them elsewhere. The code is **source-available, not open source**. See [LICENSE](LICENSE). Third-party parts keep their own licence: [MediaPipe](https://github.com/google-ai-edge/mediapipe) (Apache 2.0) and [flag-icons](https://github.com/lipis/flag-icons) (MIT).
