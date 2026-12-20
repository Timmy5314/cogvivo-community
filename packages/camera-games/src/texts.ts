/**
 * English texts for the camera games.
 *
 * The games themselves only return keys (`game.hint(t)`) and read in-game words from `game.texts`. The host app
 * translates them: Cogvivo has every text in 30+ languages (see translations/ in this repository). These English
 * versions are the defaults, used by the playground and as the reference for translators.
 */
import type { GameId } from './registry.js';

/** The instruction shown at the top of the play area, by the key that `game.hint(t)` returns. */
export const ENGLISH_HINTS: Record<string, string> = {
	calibrate: 'Look into the camera normally…',
	catch: 'Open your mouth to catch!',
	header: 'Head the ball up!',
	kite: 'Raise your eyebrows to fly!',
	steer: 'Move your head sideways to steer!',
	blow: 'Puff out your cheeks!',
	emoji: 'Copy the emoji!',
	blink: "Don't blink!",
	pong: 'Move your head: your paddle follows',
	laser: 'Move your head out of the laser!',
	balance: 'Stack leaning? Tilt your head the other way',
	snake: 'Head side to side!',
	'redLight.green': 'Green: move your head to walk!',
	'redLight.red': 'Red: freeze!',
	'redLight.caught': 'Caught! Back to the start',
	space: 'Shout PEW to shoot!',
	'space.tap': 'No microphone: tap to shoot'
};

/** Words that games draw on the canvas themselves (put them in `game.texts`). */
export const ENGLISH_TEXTS: Record<string, string> = {
	green: 'GREEN LIGHT',
	greenHelp: 'Move your head to walk!',
	red: 'RED LIGHT',
	redHelp: 'Freeze! Don’t move!',
	caught: 'CAUGHT!',
	back: 'Back to the start',
	pew: 'PEW!',
	shout: 'Shout PEW to shoot!',
	tap: 'Tap to shoot!',
	won: 'YOU WIN!',
	destroyed: 'DESTROYED!'
};

/** Messages around the game (camera state, early ending). */
export const ENGLISH_UI = {
	out: 'Out!',
	startingCamera: 'Starting camera…',
	noCamera: "Your camera isn't working.",
	noFace: 'Put your face in the picture',
	privacy: 'Your camera image stays on your device.'
};

export type GameInfo = {
	name: string;
	/** one line: what the duel is about */
	tagline: string;
	/** how to play */
	rules: string;
	/** what one point is */
	unit: string;
	icon: string;
	color: string;
};

/** Name, rules and look of every game. */
export const GAME_INFO: Record<GameId, GameInfo> = {
	catch: { name: 'Mouth catch', tagline: 'Who catches the most sweets?', rules: 'Sweets fall from the sky. Open your mouth to catch them. You have 30 seconds.', unit: 'Sweets caught', icon: '🍩', color: '#ff8a3d' },
	header: { name: 'Header', tagline: 'Who keeps the ball up longest?', rules: 'Head the ball up as many times as you can in 30 seconds.', unit: 'Headers', icon: '⚽', color: '#2ec4b6' },
	kite: { name: 'Eyebrow flyer', tagline: 'Who flies the furthest?', rules: 'Raise your eyebrows and your bird flies up. Fly through the gaps without bumping into anything.', unit: 'Gaps passed', icon: '🐤', color: '#4da3ff' },
	steer: { name: 'Head steer', tagline: 'Who dodges the most blocks?', rules: "Move or tilt your head left or right to steer the ball past the blocks. Hit a block and that block doesn't count.", unit: 'Blocks dodged', icon: '🔵', color: '#8b7cff' },
	blow: { name: 'Balloon puff', tagline: 'Who pops the most balloons?', rules: 'Puff out your cheeks and the balloon grows until it pops. Pop as many as you can in 30 seconds.', unit: 'Balloons popped', icon: '🎈', color: '#ff7ac8' },
	emoji: { name: 'Emoji copycat', tagline: 'Who copies the emojis best?', rules: 'A new emoji appears every 3 seconds. Make the same face: the camera measures it.', unit: 'Emojis copied', icon: '😜', color: '#ffc83d' },
	blink: { name: "Don't blink", tagline: 'Who blinks first?', rules: 'Keep your eyes open as long as you can. The camera sees when you blink.', unit: 'Seconds without blinking', icon: '👀', color: '#ff3b5c' },
	laser: { name: 'Laser dodge', tagline: 'Who dodges the most lasers?', rules: 'Laser cannons charge up and fire: a curtain of beams, a beam that sweeps across the screen, a wall with a hole, scissors or a spinning laser. Move your head out of the laser, or into the hole. Every attack you dodge counts, and it keeps getting faster. 30 seconds.', unit: 'Lasers dodged', icon: '🚨', color: '#ff3b5c' },
	balance: { name: 'Balance on your head', tagline: 'Who keeps the stack up the longest?', rules: 'One thing sits on your head and another keeps being added. When the stack leans to one side, tilt your head the other way. Every second with two or more things counts. You have 30 seconds.', unit: 'Seconds standing', icon: '📦', color: '#c98a4b' },
	'red-light': { name: 'Red light, green light', tagline: 'Walk while she looks away, freeze when she looks', rules: 'Green light: the doll looks away and sings. Move your head to walk towards her. Red light: she turns around. Freeze! If you move while she is looking, you go back to the start. First to the finish wins. 45 seconds.', unit: 'Metres', icon: '🚦', color: '#e8283f' },
	snake: { name: 'Snake race', tagline: 'Wiggle your snake to the finish first', rules: 'Move your head from side to side, like a snake. Every swing past the posts is a step forward. First to the finish wins. 15 seconds.', unit: 'Steps', icon: '🐍', color: '#2fbf5a' },
	space: { name: 'Space battle', tagline: 'Shout pew and shoot them down', rules: 'You fly at the same time. Steer your spaceship with your head and shout PEW to shoot. Every hit costs 10 HP. Whoever reaches 0 explodes. After 60 seconds, whoever has the most HP left wins.', unit: 'Hits', icon: '🚀', color: '#5b6cff' },
	pong: { name: 'Header pong', tagline: 'Ping-pong with your head', rules: 'Your paddle follows your head: move left and right to hit the ball back. Jerk your head up for a hard shot. If the other player misses, you score. 30 seconds.', unit: 'Goals', icon: '🏓', color: '#16c784' }
};
