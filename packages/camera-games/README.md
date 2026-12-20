# Cogvivo camera games

Party games you play with your face, right in the browser. Open your mouth to catch sweets, raise your eyebrows to fly, tilt your head to keep a stack from falling, shout "pew!" to shoot a spaceship.

These are the real games from [Cogvivo](https://cogvivo.com), where people duel each other with them. Every change merged here goes into the app.

**[▶ Play them in the playground](https://timmy5314.github.io/cogvivo-community/play/)**. No account needed, and your camera image never leaves your device.

| | | | |
|---|---|---|---|
| 🍩 Mouth catch | ⚽ Header | 🐤 Eyebrow flyer | 🔵 Head steer |
| 🎈 Balloon puff | 😜 Emoji copycat | 👀 Don't blink | 🚨 Laser dodge |
| 📦 Balance on your head | 🚦 Red light, green light | 🐍 Snake race | 🚀 Space battle |
| 🏓 Header pong | | | |

## Run it in 2 minutes

You need [Node.js](https://nodejs.org) 22 or newer.

```sh
git clone https://github.com/Timmy5314/cogvivo-community.git
cd cogvivo-community/packages/camera-games
npm install
npm run dev
```

Open the address it prints (usually http://localhost:5173). Pick a game and press **Play**.

- **No camera?** Choose **Mouse**. The mouse is your head: hold the button to open your mouth, and use E (eyebrows), C (cheeks), B (blink), S (smile), P (pucker), F (frown), W (wink) and the arrow keys (tilt).
- **Debug** shows the frame rate, how long face detection takes, and the blendshapes the camera sees.
- **Seed** decides everything random in a game. Same seed = same game, so you can replay exactly what went wrong.

Change a file in `src/` and the playground reloads.

## How it works

```
camera ──► MediaPipe Face Landmarker ──► FaceReader ──► Face ──► game.step(t, dt, face)
 (tracker.ts)   (runs in the browser)    (detector.ts)  (face.ts)   game.draw(ctx, t, face)
```

1. **`tracker.ts`** starts the front camera and loads the face model (MediaPipe, on the GPU, falling back to the CPU).
2. **`detector.ts`** reads the face from the newest camera frame. It works on a small copy of the frame and never runs more often than the device can keep up with, so the game itself stays at 60 fps.
3. **`face.ts`** turns the 478 landmarks and 52 blendshapes into a `Face` in screen pixels, mirrored like a selfie: `mouth`, `width`, `tilt`, `top`, `chin` and `blendshapes` (`jawOpen`, `browInnerUp`, `cheekPuff`, `eyeBlinkLeft` and so on).
4. **Each game** (`src/games/*.ts`) extends `FaceGame` (`game.ts`). Every frame it gets `step()` to update and `draw()` to paint on a canvas over the camera image.

A game scores with `this.score(t, x, y)`, which records the time of the point. In a duel only those times go to the server, which checks them. Whoever has the most points wins.

| File | What is in it |
|---|---|
| `src/game.ts` | `FaceGame`, the base class: points, timing, emoji sprites, balls and blocks |
| `src/games/*.ts` | the 13 games |
| `src/fx.ts` | glow, laser beams, particles, screen shake, sounds, big titles |
| `src/face.ts` | the `Face` type and the conversion from MediaPipe |
| `src/tracker.ts`, `src/detector.ts` | camera, model, and reading the face |
| `src/microphone.ts` | shout detection for voice games |
| `src/registry.ts` | every game by id: `createGame(id, seed, W, H)` |
| `src/texts.ts` | English names, rules and texts (the app translates them into 30+ languages) |
| `playground/` | the playground app (Svelte) |
| `test/` | tests that play every game from start to finish |

## Make a game better, or add one

A new game is one file. Here is the smallest one that works, "keep your mouth open":

```ts
import { FaceGame } from '../game.js';
import type { Face } from '../face.js';

export class OpenWideGame extends FaceGame {
	private openSince = -1;
	hint() {
		return 'openWide'; // add the English text to ENGLISH_HINTS in texts.ts
	}
	step(t: number, _dt: number, face: Face | null) {
		const open = !!face && (face.blendshapes.jawOpen ?? 0) > 0.5;
		if (!open) this.openSince = -1;
		else if (this.openSince < 0) this.openSince = t;
		else if (t - this.openSince >= 1000) {
			this.score(t, face!.mouth.x, face!.mouth.y); // one point per second with your mouth open
			this.openSince = t;
		}
	}
	draw(c: CanvasRenderingContext2D, t: number, face: Face | null) {
		if (face) this.emoji(c, this.openSince >= 0 ? '😮' : '😐', face.mouth.x, face.mouth.y, this.unit * 0.15);
		this.drawEffects(c, t);
	}
}
```

Register it in `src/registry.ts` and `src/texts.ts`, and it shows up in the playground.

### Rules that keep duels fair

- **Use `this.rand()` for anything random that matters to the game** (where things appear, when, how fast). Both players of a duel get the same seed, so they get the same game. `Math.random()` is fine for decoration such as particles.
- **Never change the order of `this.rand()` calls in an existing game** unless you mean to change the game. Players on an older and a newer version would then see different games.
- **Sizes come from `this.unit`** (the short side of the play area), so the game looks the same on every screen.
- **Messages between phones** (`net.send()`, `receive()`) and the result of `extra()` are a protocol. Do not rename their keys.
- **Keep it fast.** No `shadowBlur` and no big images. Cache what you can, because it has to run on a cheap phone.

### Before you open a pull request

```sh
npm test        # plays every game from start to finish, checks points and determinism
npm run check   # type check
```

Then open a pull request with a short description and, if you can, a screenshot or a short clip from the playground. Read [CONTRIBUTING.md](../../CONTRIBUTING.md) first.

Good places to start are the issues labelled [`good first issue`](https://github.com/Timmy5314/cogvivo-community/labels/good%20first%20issue) and [`camera-games`](https://github.com/Timmy5314/cogvivo-community/labels/camera-games).

## Privacy

Face detection runs completely on the device with [MediaPipe](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker) (Apache 2.0). No image or face data is sent anywhere. Only the point times of a duel go to Cogvivo.

## License

This is **source-available, not open source**. You may read the code, run it on your own computer, change it and send your changes back as a pull request. You may not use it in another app, website or product. See [LICENSE](../../LICENSE). © 2026 Tim Wijnands. Cogvivo™ is a trademark of Tim Wijnands.
