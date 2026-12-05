import { describe, expect, it } from 'vitest';
import { ENGLISH_HINTS, ENGLISH_TEXTS, GAME_IDS, GAME_INFO, FaceGame, createGame, gameDuration, isGameId, type GameId } from '../src/index.js';
import { fakeContext } from './setup.js';
import { scriptedFace } from './helpers.js';

const W = 360, H = 480;

/** Plays a whole game the way a host does (small steps, draw every frame) and returns what happened. */
function play(id: GameId, seed: number, style: 'busy' | 'still') {
	const game = createGame(id, seed, W, H);
	game.texts = { ...ENGLISH_TEXTS };
	const c = fakeContext();
	const hints = new Set<string>();
	const duration = gameDuration(id);
	let t = 0;
	while (t < duration) {
		const dt = 16 + ((t / 16) % 3) * 8;
		t += dt;
		const face = scriptedFace(t, W, H, style);
		game.opponent = Math.floor(t / 1000);
		if (!game.done) {
			const steps = Math.max(1, Math.ceil(dt / 17));
			for (let i = steps - 1; i >= 0 && !game.done; i--) game.step(Math.min(t - (i * dt) / steps, duration), dt / steps, face);
		}
		game.draw(c, Math.min(t, duration), face);
		hints.add(game.hint(t));
		if (id === 'space' && t % 500 < dt) game.tap();
	}
	return { points: [...game.points], hints, game };
}

describe('every game', () => {
	for (const id of GAME_IDS) {
		describe(id, () => {
			it('has a name, rules and an icon', () => {
				expect(GAME_INFO[id].name).toBeTruthy();
				expect(GAME_INFO[id].rules.length).toBeGreaterThan(20);
				expect(isGameId(id)).toBe(true);
			});
			it('lasts as long as gameDuration() says', () => {
				expect(createGame(id, 1, W, H).duration).toBe(gameDuration(id));
			});
			it('plays a whole game without errors, with valid point times', () => {
				for (const style of ['busy', 'still'] as const) {
					const { points, game } = play(id, 42, style);
					expect(game).toBeInstanceOf(FaceGame);
					for (let i = 0; i < points.length; i++) {
						expect(points[i]).toBeGreaterThanOrEqual(0);
						expect(points[i]).toBeLessThanOrEqual(gameDuration(id));
						if (i) expect(points[i]).toBeGreaterThanOrEqual(points[i - 1]);
					}
				}
			});
			it('is the same game for the same seed (both players of a duel see the same thing)', () => {
				expect(play(id, 7, 'busy').points).toEqual(play(id, 7, 'busy').points);
			});
			it('only returns hint keys that have an English text', () => {
				for (const h of play(id, 3, 'busy').hints) if (h) expect(ENGLISH_HINTS[h], `hint "${h}"`).toBeTruthy();
			});
		});
	}
});
