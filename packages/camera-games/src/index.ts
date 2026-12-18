/**
 * Cogvivo camera games: party games you play with your face, in the browser.
 *
 * Start with the playground (playground/) to see how a host uses this package, and with game.ts to see how a game
 * is built. See README.md.
 */
export { FaceGame, DEFAULT_DURATION, AWAY_AFTER, advanceGame, emojiSprite, tintedEmojiSprite, type NetLink, type Ending } from './game.js';
export { faceFromLandmarks, blend, type Face, type FaceResult, type XY } from './face.js';
export { createRandom } from './random.js';
export { setAudioProvider, gameAudio, type AudioProvider } from './audio.js';
export * from './fx.js';
export {
	configureTracker,
	cameraPreview,
	preloadFaceModel,
	startFaceCamera,
	stopFaceCamera,
	switchToCpu,
	cameraAllowed,
	trackerStatus,
	MEDIAPIPE_VERSION,
	type FaceCamera,
	type Landmarker,
	type TrackerConfig
} from './tracker.js';
export { FrameDetector, FaceReader, FACE_MAX_AGE, createEyeReader, type DetectorStats, type EyeReading } from './detector.js';
export { Microphone, openMicrophone, closeMicrophone, microphoneAllowed } from './microphone.js';
export {
	GAME_IDS,
	SOLO_GAME_IDS,
	LIVE_GAME_IDS,
	RACE_GAME_IDS,
	createGame,
	gameDuration,
	isGameId,
	isLiveGame,
	isRace,
	usesMicrophone,
	type GameId,
	type SoloGameId,
	type LiveGameId
} from './registry.js';
export { ENGLISH_HINTS, ENGLISH_TEXTS, ENGLISH_UI, GAME_INFO, type GameInfo } from './texts.js';
export { CatchGame } from './games/catch.js';
export { HeaderGame } from './games/header.js';
export { KiteGame } from './games/kite.js';
export { SteerGame } from './games/steer.js';
export { BlowGame } from './games/blow.js';
export { EmojiGame } from './games/emoji.js';
export { BlinkGame } from './games/blink.js';
export { LaserGame } from './games/laser.js';
export { BalanceGame } from './games/balance.js';
export { RedLightGame, RED_LIGHT_DURATION, RED_LIGHT_GOAL } from './games/red-light.js';
export { SnakeGame, SNAKE_GOAL, SNAKE_DURATION } from './games/snake.js';
export { SpaceGame, SPACE_DURATION } from './games/space.js';
export { PongGame } from './games/pong.js';
