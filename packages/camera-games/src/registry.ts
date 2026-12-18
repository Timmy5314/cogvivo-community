/**
 * Every camera game by id, and how to create one.
 *
 * Solo games can be played alone, against a recording or against a friend: only the point times count.
 * Live games (Pong, Space battle) need a NetLink: both phones play at the same time and send each other messages.
 * Without a live opponent the computer plays the other side.
 */
import { FaceGame, DEFAULT_DURATION, type NetLink } from './game.js';
import { CatchGame } from './games/catch.js';
import { HeaderGame } from './games/header.js';
import { KiteGame } from './games/kite.js';
import { SteerGame } from './games/steer.js';
import { BlowGame } from './games/blow.js';
import { EmojiGame } from './games/emoji.js';
import { BlinkGame } from './games/blink.js';
import { LaserGame } from './games/laser.js';
import { BalanceGame } from './games/balance.js';
import { RedLightGame, RED_LIGHT_DURATION } from './games/red-light.js';
import { SnakeGame, SNAKE_DURATION } from './games/snake.js';
import { SpaceGame, SPACE_DURATION } from './games/space.js';
import { PongGame } from './games/pong.js';

export const SOLO_GAME_IDS = ['catch', 'header', 'kite', 'steer', 'blow', 'emoji', 'blink', 'laser', 'balance', 'red-light', 'snake'] as const;
export const LIVE_GAME_IDS = ['space', 'pong'] as const;
export const GAME_IDS = [...SOLO_GAME_IDS, ...LIVE_GAME_IDS] as const;
export type SoloGameId = (typeof SOLO_GAME_IDS)[number];
export type LiveGameId = (typeof LIVE_GAME_IDS)[number];
export type GameId = SoloGameId | LiveGameId;

/** Races: the first to the finish wins (with equal points, whoever scored their last point earlier wins). */
export const RACE_GAME_IDS = ['red-light', 'snake'] as const;

export const isGameId = (s: unknown): s is GameId => typeof s === 'string' && (GAME_IDS as readonly string[]).includes(s);
export const isLiveGame = (s: unknown): s is LiveGameId => (LIVE_GAME_IDS as readonly unknown[]).includes(s);
export const isRace = (s: unknown) => (RACE_GAME_IDS as readonly unknown[]).includes(s);
/** Games you play with your voice as well. */
export const usesMicrophone = (s: unknown) => s === 'space';

/** How long a game lasts (ms). */
export const gameDuration = (id: GameId) =>
	id === 'space' ? SPACE_DURATION : id === 'red-light' ? RED_LIGHT_DURATION : id === 'snake' ? SNAKE_DURATION : DEFAULT_DURATION;

const SOLO: Record<SoloGameId, new (seed: number, W: number, H: number) => FaceGame> = {
	catch: CatchGame,
	header: HeaderGame,
	kite: KiteGame,
	steer: SteerGame,
	blow: BlowGame,
	emoji: EmojiGame,
	blink: BlinkGame,
	laser: LaserGame,
	balance: BalanceGame,
	'red-light': RedLightGame,
	snake: SnakeGame
};

/**
 * Creates a game. `seed` decides everything random in it (use the same seed for both players of a duel); W x H is
 * the play-area size in CSS pixels. For a live game, pass the NetLink; without one the computer plays the other side.
 */
export function createGame(id: GameId, seed: number, W: number, H: number, net?: NetLink | null): FaceGame {
	if (id === 'pong' || id === 'space') {
		const game = id === 'pong' ? new PongGame(seed, W, H) : new SpaceGame(seed, W, H);
		if (net) game.connect(net);
		return game;
	}
	return new SOLO[id](seed, W, H);
}
