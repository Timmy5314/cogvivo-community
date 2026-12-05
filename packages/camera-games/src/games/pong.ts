import { FaceGame, DEFAULT_DURATION, type NetLink } from '../game.js';
import type { Face } from '../face.js';
import { createRandom } from '../random.js';

const FIELD_HEIGHT = 4 / 3; // height of the shared field (its width is 1)
const BALL_RADIUS = 0.045;
const PADDLE_HALF_WIDTH = 0.14;
const PADDLE_HALF_THICKNESS = 0.022;
const PADDLE_INSET = 0.13; // distance from a paddle to its own back line
const START_SPEED = 1.0, MAX_SPEED = 2.3, SPEEDUP = 1.09; // ball speed (field widths per second) and the factor per hit
const SMASH_BOOST = 1.45; // a smash is this much faster (for that one hit only)
const SMASH_HEAD_SPEED = 1.1; // upward head speed for a smash, in face heights per second
const HEAD_GAIN = 2.6; // your paddle moves this many times as far sideways as your head
const FIRST_SERVE_MS = 1600; // time until the first ball
const NEXT_SERVE_MS = 1000; // time between a goal and the next ball
const POSITION_INTERVAL = 160; // how often my paddle position is sent to the other phone (ms)
const BOT_SPEED = 0.3; // speed of the computer's paddle
const MAX_WAIT_MS = 1400; // how long I wait for the other phone's message before continuing on my own
const FINAL_LOCK_MS = 700; // nothing is decided in the last ms: a last-moment goal would reach the other phone too late
const RESEND_MS = 140; // a hit or goal message is sent again after this many ms, in case the first one gets lost

// Math.max/Math.min based, which differs from `clamp` in fx.ts in edge cases (-0 at a bound of 0); kept so results
// stay bit-identical with earlier versions.
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

type Ball = { x: number; y: number; vx: number; vy: number; speed: number; hot: boolean };

/**
 * Head Pong: a live duel where you move a paddle with your head.
 *
 * Both players play at the same time in the same field: your paddle is at the bottom and follows your head sideways,
 * the opponent's paddle is at the top. Whoever misses the ball gives the other player a goal (a point). Jerk your head
 * up at the moment the ball hits your paddle for a smash.
 *
 * Fair despite network lag: each phone only decides about its OWN paddle. When I hit the ball I send its new path
 * (position, velocity, time) to the other phone; when I miss I send "goal". The ball takes at least half a second to
 * cross the field, so that message arrives well before it matters. Until it arrives, the other phone predicts the
 * ball itself using the position of my paddle that it sees.
 *
 * The field is the same for both players: width 1, height 4/3 (the play area is always 3:4). Player a has their paddle
 * at the bottom (large y), player b at the top; b sees the field rotated half a turn so they are at the bottom too.
 * Without a real opponent (a practice game) the computer plays the other paddle.
 */
export class PongGame extends FaceGame {
	private net: NetLink = { role: 'a', live: false, send: () => {} };
	private ballInPlay: Ball | null = null;
	private seq = 0; // counts every hit and every goal: old messages are recognised by it
	private serveAt = FIRST_SERVE_MS; // time of the next serve
	private myX = 0.5; // my paddle, in the shared field
	private theirX = 0.5; // the opponent's paddle as I draw it
	private theirTarget = 0.5; // where the opponent's paddle is moving to (last message)
	private prevTop: { y: number; t: number } | null = null;
	private headUpSpeed = 0; // upward speed of my head (face heights per second)
	private lastPositionSent = 0;
	private predicted = false; // I predicted an opponent hit myself and am waiting for their message
	private pastSince = -1; // since when the ball has been past the opponent's paddle without a message
	private flash = { until: -1, good: true };
	private myPaddleFlash = -1;
	private theirPaddleFlash = -1;
	goalsAgainst = 0;
	private lastGoalSeq = -1;
	private resends: { at: number; payload: Record<string, unknown> }[] = [];
	/** a hit or goal: send it now and once more shortly after (the other phone recognises duplicates by the sequence number) */
	private sendWithRetry(t: number, payload: Record<string, unknown>) {
		if (!this.net.live) return;
		this.net.send(payload);
		this.resends.push({ at: t + RESEND_MS, payload });
	}

	connect(net: NetLink) {
		this.net = net;
	}
	hint() {
		return 'pong';
	}

	private get isPlayerA() {
		return this.net.role === 'a';
	}
	/** the y of my paddle and of the opponent's, in the shared field */
	private get myY() {
		return this.isPlayerA ? FIELD_HEIGHT - PADDLE_INSET : PADDLE_INSET;
	}
	private get theirY() {
		return this.isPlayerA ? PADDLE_INSET : FIELD_HEIGHT - PADDLE_INSET;
	}
	/** is the ball moving towards my side? */
	private isComingToMe(b: Ball) {
		return this.isPlayerA ? b.vy > 0 : b.vy < 0;
	}

	/** the ball for serve n: the same on both phones (derived from the seed) */
	private serve(n: number): Ball {
		const rand = createRandom((this.baseSeed ^ Math.imul(n + 1, 0x9e3779b1)) >>> 0);
		const angle = (rand() - 0.5) * 1.2;
		const towardsA = rand() < 0.5;
		return { x: 0.35 + rand() * 0.3, y: FIELD_HEIGHT / 2, vx: Math.sin(angle) * START_SPEED, vy: (towardsA ? 1 : -1) * Math.cos(angle) * START_SPEED, speed: START_SPEED, hot: false };
	}
	private baseSeed: number;
	constructor(seed: number, W: number, H: number) {
		super(seed, W, H);
		this.baseSeed = seed >>> 0;
	}

	/** a hit: the ball's new path off a paddle (offset = -1 to 1: where on the paddle it hit) */
	private hit(b: Ball, offset: number, up: boolean, smash: boolean) {
		b.speed = Math.min(MAX_SPEED, b.speed * SPEEDUP);
		const force = b.speed * (smash ? SMASH_BOOST : 1);
		const angle = clamp(offset, -1, 1) * 0.95;
		b.vx = Math.sin(angle) * force;
		b.vy = (up ? -1 : 1) * Math.cos(angle) * force;
		b.hot = smash;
	}

	// Messages between the phones. Their keys and values are a stable protocol between app versions; do not rename them:
	//   { pg: 1, k: 'p', x }                             my paddle position (rounded to 3 decimals)
	//   { pg: 1, k: 'h', q, t, x, y, vx, vy, s, sm }     I hit the ball: sequence number, time, its new path,
	//                                                    speed (s) and smash (sm: 1 or 0)
	//   { pg: 1, k: 'g', q, t }                          I missed: a goal for you
	/** a message from the other phone */
	receive(payload: Record<string, unknown>, t: number) {
		if (payload.pg !== 1) return;
		if (payload.k === 'p' && typeof payload.x === 'number') {
			this.theirTarget = clamp(payload.x, 0, 1);
			return;
		}
		const seq = Number(payload.q);
		if (!Number.isFinite(seq)) return;
		// A goal always counts exactly once, even if I already returned a predicted ball in the meantime (slow
		// connection): otherwise the other phone would count a goal against itself that I never get.
		if (payload.k === 'g' ? seq <= this.lastGoalSeq || seq < this.seq - 2 : seq < this.seq) return; // an old message
		if (payload.k === 'h') {
			// the opponent hit the ball: their path is the real one; move it forward to now
			const b: Ball = { x: Number(payload.x), y: Number(payload.y), vx: Number(payload.vx), vy: Number(payload.vy), speed: Number(payload.s) || START_SPEED, hot: payload.sm === 1 };
			if (![b.x, b.y, b.vx, b.vy].every(Number.isFinite)) return;
			this.seq = seq + 1;
			this.ballInPlay = b;
			this.predicted = false;
			this.pastSince = -1;
			this.theirPaddleFlash = t + 160;
			this.advance(b, clamp(t - Number(payload.t), 0, 600) / 1000);
		} else if (payload.k === 'g') {
			// the opponent missed: a goal for me
			this.lastGoalSeq = seq;
			this.seq = Math.max(this.seq, seq + 1);
			this.ballInPlay = null;
			this.predicted = false;
			this.pastSince = -1;
			this.serveAt = (Number.isFinite(Number(payload.t)) ? Math.min(t, Number(payload.t)) : t) + NEXT_SERVE_MS;
			this.score(t, this.W / 2, this.H * 0.3, '+1');
			this.flash = { until: t + 420, good: true };
		}
	}

	/** let the ball fly freely for s seconds (bouncing off the side walls only) */
	private advance(b: Ball, s: number) {
		b.x += b.vx * s;
		b.y += b.vy * s;
		if (b.x < BALL_RADIUS) {
			b.x = BALL_RADIUS + (BALL_RADIUS - b.x);
			b.vx = Math.abs(b.vx);
		}
		if (b.x > 1 - BALL_RADIUS) {
			b.x = 1 - BALL_RADIUS - (b.x - (1 - BALL_RADIUS));
			b.vx = -Math.abs(b.vx);
		}
	}

	step(t: number, dt: number, face: Face | null) {
		const s = dt / 1000;
		// my paddle follows my head (on my screen); in the shared field player b is mirrored
		if (face) {
			const fx = (face.top.x + face.chin.x) / 2 / this.W;
			const onScreen = clamp(0.5 + (fx - 0.5) * HEAD_GAIN, PADDLE_HALF_WIDTH * 0.6, 1 - PADDLE_HALF_WIDTH * 0.6);
			const target = this.isPlayerA ? onScreen : 1 - onScreen;
			this.myX += (target - this.myX) * Math.min(1, s * 18);
			if (this.prevTop && t > this.prevTop.t) {
				const v = -(face.top.y - this.prevTop.y) / ((t - this.prevTop.t) / 1000) / Math.max(1, face.height);
				this.headUpSpeed = this.headUpSpeed * 0.6 + v * 0.4;
			}
			this.prevTop = { y: face.top.y, t };
		} else {
			this.prevTop = null;
			this.headUpSpeed = 0;
		}
		while (this.resends.length && this.resends[0].at <= t) this.net.send(this.resends.shift()!.payload);
		if (t - this.lastPositionSent >= POSITION_INTERVAL) {
			this.lastPositionSent = t;
			if (this.net.live) this.net.send({ pg: 1, k: 'p', x: Math.round(this.myX * 1000) / 1000 });
		}
		// the opponent's paddle: towards its last reported position, or the computer following the ball
		if (!this.net.live) {
			const current = this.ballInPlay;
			this.theirTarget = current && !this.isComingToMe(current) ? current.x : 0.5;
			this.theirX = clamp(this.theirX + clamp(this.theirTarget - this.theirX, -BOT_SPEED * s, BOT_SPEED * s), PADDLE_HALF_WIDTH * 0.6, 1 - PADDLE_HALF_WIDTH * 0.6);
		} else this.theirX += (this.theirTarget - this.theirX) * Math.min(1, s * 14);

		if (!this.ballInPlay) {
			if (t >= this.serveAt && t < DEFAULT_DURATION - FINAL_LOCK_MS - 300) {
				this.ballInPlay = this.serve(this.seq);
				this.advance(this.ballInPlay, clamp(t - this.serveAt, 0, 500) / 1000); // I'm slightly behind the other phone: catch up
				this.predicted = false;
				this.pastSince = -1;
			}
			return;
		}
		if (t > DEFAULT_DURATION - FINAL_LOCK_MS) {
			this.ballInPlay = null; // time is up: the ball is gone, nothing more to decide
			return;
		}
		const b = this.ballInPlay;
		const prevY = b.y;
		this.advance(b, s);

		if (this.isComingToMe(b)) {
			// my side: I decide
			const line = this.myY;
			const atPaddle = this.isPlayerA ? prevY + BALL_RADIUS <= line + 0.03 && b.y + BALL_RADIUS >= line : prevY - BALL_RADIUS >= line - 0.03 && b.y - BALL_RADIUS <= line;
			if (atPaddle && face && Math.abs(b.x - this.myX) < PADDLE_HALF_WIDTH + BALL_RADIUS * 0.7) {
				const smash = this.headUpSpeed > SMASH_HEAD_SPEED;
				// for player b left and right are mirrored on screen, but the field stays the same
				this.hit(b, (b.x - this.myX) / PADDLE_HALF_WIDTH, this.isPlayerA, smash);
				b.y = this.isPlayerA ? line - BALL_RADIUS : line + BALL_RADIUS;
				this.myPaddleFlash = t + 160;
				const seq = this.seq++;
				this.sendWithRetry(t, { pg: 1, k: 'h', q: seq, t: Math.round(t), x: b.x, y: b.y, vx: b.vx, vy: b.vy, s: b.speed, sm: smash ? 1 : 0 });
			} else if (this.isPlayerA ? b.y > FIELD_HEIGHT + BALL_RADIUS * 2 : b.y < -BALL_RADIUS * 2) {
				// missed: a goal for the opponent
				const seq = this.seq++;
				this.sendWithRetry(t, { pg: 1, k: 'g', q: seq, t: Math.round(t) });
				this.goalsAgainst++;
				this.ballInPlay = null;
				this.serveAt = t + NEXT_SERVE_MS;
				this.flash = { until: t + 420, good: false };
			}
			return;
		}
		// the opponent's side
		const line = this.theirY;
		const atPaddle = this.isPlayerA ? prevY - BALL_RADIUS >= line - 0.03 && b.y - BALL_RADIUS <= line : prevY + BALL_RADIUS <= line + 0.03 && b.y + BALL_RADIUS >= line;
		if (!this.net.live) {
			// against the computer I decide here myself
			if (atPaddle && Math.abs(b.x - this.theirX) < PADDLE_HALF_WIDTH + BALL_RADIUS * 0.7) {
				this.hit(b, (b.x - this.theirX) / PADDLE_HALF_WIDTH + (this.rand() - 0.5) * 0.9, !this.isPlayerA, false);
				b.y = this.isPlayerA ? line + BALL_RADIUS : line - BALL_RADIUS;
				this.theirPaddleFlash = t + 160;
				this.seq++;
			} else if (this.isPlayerA ? b.y < -BALL_RADIUS * 2 : b.y > FIELD_HEIGHT + BALL_RADIUS * 2) {
				this.seq++;
				this.ballInPlay = null;
				this.serveAt = t + NEXT_SERVE_MS;
				this.score(t, this.W / 2, this.H * 0.3, '+1');
				this.flash = { until: t + 420, good: true };
			}
			return;
		}
		// live: the opponent decides. Until their message arrives I predict using the paddle position I see.
		if (atPaddle && !this.predicted) {
			this.pastSince = t;
			if (Math.abs(b.x - this.theirX) < PADDLE_HALF_WIDTH + BALL_RADIUS * 0.7) {
				this.predicted = true;
				this.hit(b, (b.x - this.theirX) / PADDLE_HALF_WIDTH, !this.isPlayerA, false);
				b.y = this.isPlayerA ? line + BALL_RADIUS : line - BALL_RADIUS;
			}
		}
		// no message arrived (connection lost): carry on by myself after a while, so the game doesn't get stuck
		if (this.pastSince >= 0 && t - this.pastSince > MAX_WAIT_MS) {
			this.pastSince = -1;
			if (this.predicted) {
				this.predicted = false;
				this.seq++;
			} else {
				this.seq++;
				this.ballInPlay = null;
				this.serveAt = t + NEXT_SERVE_MS;
			}
		} else if (!this.predicted && (this.isPlayerA ? b.y < -BALL_RADIUS * 3 : b.y > FIELD_HEIGHT + BALL_RADIUS * 3)) {
			// on my screen the ball is already out: it waits there for the opponent's message
			b.y = this.isPlayerA ? -BALL_RADIUS * 3 : FIELD_HEIGHT + BALL_RADIUS * 3;
		}
	}

	draw(c: CanvasRenderingContext2D, t: number) {
		const W = this.W, H = this.H;
		// from the shared field to my screen: player b sees it rotated half a turn
		const screenX = (x: number) => (this.isPlayerA ? x : 1 - x) * W;
		const screenY = (y: number) => ((this.isPlayerA ? y : FIELD_HEIGHT - y) / FIELD_HEIGHT) * H;
		c.save();
		// the field: slightly dimmed, with a center line
		c.fillStyle = 'rgba(8,10,22,0.28)';
		c.fillRect(0, 0, W, H);
		c.strokeStyle = 'rgba(255,255,255,0.35)';
		c.lineWidth = Math.max(2, W * 0.006);
		c.setLineDash([W * 0.035, W * 0.03]);
		c.beginPath();
		c.moveTo(W * 0.04, H / 2);
		c.lineTo(W * 0.96, H / 2);
		c.stroke();
		c.setLineDash([]);
		c.restore();
		// the paddles: mine gold at the bottom, the opponent's blue at the top
		const drawPaddle = (x: number, y: number, color: string, dark: string, lit: boolean) => {
			const w = PADDLE_HALF_WIDTH * 2 * W, h = ((PADDLE_HALF_THICKNESS * 2) / FIELD_HEIGHT) * H;
			this.block(c, screenX(x) - w / 2, screenY(y) - h / 2, w, h, lit ? '#ffffff' : color, lit ? color : dark);
		};
		drawPaddle(this.theirX, this.theirY, '#4da3ff', '#1c5fb8', t < this.theirPaddleFlash);
		drawPaddle(this.myX, this.myY, '#ffc83d', '#c98a00', t < this.myPaddleFlash);
		// the ball
		if (this.ballInPlay) {
			const b = this.ballInPlay;
			const radius = BALL_RADIUS * W;
			if (b.hot) {
				// a smash leaves a faint trail
				c.save();
				c.globalAlpha = 0.5;
				this.ball(c, screenX(b.x - b.vx * 0.03), screenY(b.y - b.vy * 0.03), radius * 0.9, '#ff8a3d');
				c.restore();
			}
			this.ball(c, screenX(b.x), screenY(b.y), radius, b.hot ? '#ff8a3d' : '#f4f4f8');
		} else if (t < DEFAULT_DURATION - FINAL_LOCK_MS - 300 && this.serveAt - t < 600 && this.serveAt - t > 0) {
			// the next ball grows in at the center
			const next = this.serve(this.seq);
			this.ball(c, screenX(next.x), screenY(next.y), BALL_RADIUS * W * (1 - (this.serveAt - t) / 600), '#f4f4f8');
		}
		// a short green (goal for me) or red (goal against me) flash over the whole field
		if (t < this.flash.until) {
			c.save();
			c.globalAlpha = 0.3 * ((this.flash.until - t) / 420);
			c.fillStyle = this.flash.good ? '#2fd66b' : '#ff3b5c';
			c.fillRect(0, 0, W, H);
			c.restore();
		}
		this.drawEffects(c, t);
	}
}
