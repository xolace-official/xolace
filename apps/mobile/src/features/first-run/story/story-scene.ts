import { BEATS } from "../copy";
import { clamp, ease, seg } from "../first-run-motion";

export const NB = BEATS.length;
export const DUR = BEATS.map((b) => b.ms);

/** The beat before the first: the landing, which waits for a tap instead of moving on. */
export const LANDING = -1;
export const BEAT = { crowd: 2, mirror: 0, vent: 1, xolacers: 3 } as const;

/** The opening, in ms: the launch's dots spell the wordmark, become Flux, then the words. */
export const OPEN = {
	account: 1950,
	body: 1650,
	cta: 1800,
	flux: 1650,
	over: 3600,
	title: 1500,
} as const;
/** When the Mirror's tangle turns into a word. */
export const NAMED_AT = 2600;
/** Vent shows what it does by itself, in case nobody holds. */
const VENT_DEMO = { from: 2600, to: 4900 } as const;
/** How long a press lasts before it is a hold. */
const HOLD_MS = 220;
const VENT_IN = 1.5;
const VENT_OUT = 2.6;

export const LEFT_TAP = 130;
export const SWIPE = 50;

export const EV = {
	beat: 1,
	closed: 16,
	intake: 8,
	opening: 32,
	rumble: 64,
	seat: 2,
	seated: 4,
	tick: 128,
} as const;
const F = { intake: 16, named: 1, rumble: 2, seated: 8 } as const;
export const PROV = { apple: 1, google: 2, none: 0 } as const;
export const AUTH = { back: 1100, done: 4000, seated: 1800 } as const;

export interface SEng {
	aHold: number;
	authAt: number;
	authProv: number;
	bar: number;
	beat: number;
	/** Where the coal leaves from, in board points: the middle of the button that was tapped. */
	coalY: number;
	/** A finger is down: the bars wait, and the dots under it move aside. */
	down: boolean;
	ev: number;
	fired: number;
	hold: number;
	lx: number;
	ly: number;
	moved: boolean;
	now: number;
	okAt: number;
	/** The beat before this one, and how old it was when it was left. */
	prev: number;
	prevAge: number;
	rm: boolean;
	seatAt: number;
	seatOff: number;
	sr: boolean;
	sx: number;
	sy: number;
	t0: number;
	t0d: number;
	tb: number;
	vent: number;
}

export function freshStory(
	rm: boolean,
	beat: number,
	hold: number,
	seat: boolean
): SEng {
	return {
		aHold: -1,
		authAt: -1,
		authProv: 0,
		bar: 0,
		beat,
		coalY: 0,
		down: false,
		ev: 0,
		fired: 0,
		hold,
		lx: 0,
		ly: 0,
		moved: false,
		now: 0,
		okAt: -1,
		prev: beat,
		prevAge: 0,
		rm,
		seatAt: seat ? 0 : -1,
		seatOff: -1,
		sr: false,
		sx: 0,
		sy: 0,
		t0: 0,
		t0d: 0,
		tb: 0,
		vent: 0,
	};
}

export function ageT(e: SEng) {
	"worklet";
	return e.hold >= 0 ? e.hold : e.now - e.t0;
}
export function ageB(e: SEng) {
	"worklet";
	return e.hold >= 0 && e.seatAt < 0 ? e.hold : e.now - e.tb;
}
/** How long the beat on screen has been there. The landing opens with the app, not with a beat. */
export function ageOfBeat(e: SEng) {
	"worklet";
	return e.beat === LANDING ? ageT(e) : ageB(e);
}
function ageOf(e: SEng, at: number) {
	"worklet";
	return at >= 0 ? e.now - at : -1;
}
export function ageAuth(e: SEng) {
	"worklet";
	if (e.aHold >= 0) {
		return e.aHold;
	}
	if (e.authAt < 0) {
		return -1;
	}
	if (e.okAt < 0) {
		return Math.min(e.now - e.authAt, AUTH.back - 1);
	}
	return AUTH.back + (e.now - e.okAt);
}

export function ageSpin(e: SEng) {
	"worklet";
	if (e.aHold >= 0) {
		return e.aHold;
	}
	return ageOf(e, e.authAt);
}

/** How lit your place beside Flux is: 0 until the coal lands, then 1. */
export function seatedIn(e: SEng) {
	"worklet";
	const aa = ageAuth(e);
	if (aa < AUTH.seated) {
		return 0;
	}
	return e.rm ? 1 : clamp((aa - AUTH.seated) / 900);
}

export function beginAuth(e: SEng, prov: number, coalY: number) {
	"worklet";
	if (e.seatAt < 0 || e.authAt >= 0) {
		return;
	}
	e.authProv = prov;
	e.coalY = coalY;
	e.authAt = e.now;
	e.okAt = -1;
}

export function authOk(e: SEng) {
	"worklet";
	if (e.authAt < 0 || e.okAt >= 0) {
		return;
	}
	e.okAt = e.now;
}

export function authReset(e: SEng) {
	"worklet";
	e.authProv = 0;
	e.authAt = -1;
	e.okAt = -1;
	e.fired &= ~(F.seated | F.intake);
}
export function ageSeat(e: SEng) {
	"worklet";
	if (e.seatAt < 0) {
		return -1;
	}
	return e.hold >= 0 ? e.hold : e.now - e.seatAt;
}

function seatOpen(e: SEng) {
	"worklet";
	let so = 0;
	const s = ageSeat(e);
	if (s >= 0) {
		so = e.rm ? clamp(s / 250) : ease(seg(s, 0, 600));
	}
	const off = ageOf(e, e.seatOff);
	if (e.seatAt < 0 && off >= 0) {
		so = e.rm ? 1 - clamp(off / 250) : 1 - ease(seg(off, 0, 450));
	}
	return clamp(so);
}

/** How much of the landing or the card shows: gone before the seat comes, back after it. */
export function offSeat(e: SEng) {
	"worklet";
	return 1 - clamp(seatOpen(e) * 2);
}

/** How much of the seat's own words and buttons show. */
export function onSeat(e: SEng) {
	"worklet";
	return clamp(seatOpen(e) * 2 - 1);
}

export function openSeat(e: SEng) {
	"worklet";
	if (e.seatAt >= 0) {
		return;
	}
	e.seatAt = e.now;
	e.seatOff = -1;
	e.authProv = 0;
	e.authAt = -1;
	e.okAt = -1;
	e.down = false;
	e.ev |= EV.seat;
}

/** Back to whatever the seat was opened from: a card, or the landing. */
export function closeSeat(e: SEng) {
	"worklet";
	if (e.seatAt < 0 || e.authAt >= 0) {
		return;
	}
	e.seatAt = -1;
	e.seatOff = e.now;
	e.hold = -1;
	if (e.beat !== LANDING) {
		e.bar = Math.min(e.bar, DUR[e.beat] * 0.6);
	}
	e.ev |= EV.closed;
}

export function goBeat(e: SEng, n: number) {
	"worklet";
	if (e.seatAt >= 0) {
		return;
	}
	if (n >= NB) {
		openSeat(e);
		return;
	}
	if (n < 0) {
		e.bar = 0;
		return;
	}
	e.prevAge = ageOfBeat(e);
	e.prev = e.beat;
	e.beat = n;
	e.tb = e.now;
	e.bar = 0;
	e.down = false;
	e.fired = 0;
	e.ev |= EV.beat;
}

/** A tap during the opening: straight to Flux and the words. */
export function hurryOpening(e: SEng) {
	"worklet";
	if (e.beat === LANDING && e.hold < 0 && ageT(e) < OPEN.title) {
		e.t0 = e.now - OPEN.title;
	}
}

const SETTLED_MS = 1500;

/** Under Reduce Motion, once nothing on screen is changing, a frame has nothing to draw. */
export function storySettled(e: SEng) {
	"worklet";
	if (!e.rm || e.now === 0 || e.down || e.authAt >= 0 || e.vent > 0) {
		return false;
	}
	return e.now - Math.max(e.t0, e.tb, e.seatAt, e.seatOff) > SETTLED_MS;
}

/** A finger has been down long enough to mean it. */
function held(e: SEng) {
	"worklet";
	return e.down && e.now - e.t0d > HOLD_MS;
}

function stepVent(e: SEng, dt: number, b: number) {
	"worklet";
	const on = e.beat === BEAT.vent && e.seatAt < 0;
	const demo = !e.rm && b > VENT_DEMO.from && b < VENT_DEMO.to;
	const letting = on && held(e);
	if (letting && !(e.fired & F.rumble)) {
		e.fired |= F.rumble;
		e.ev |= EV.rumble;
	}
	if (!e.down) {
		e.fired &= ~F.rumble;
	}
	const want = letting || (on && demo) ? 1 : 0;
	e.vent +=
		(want - e.vent) * Math.min(1, (dt / 1000) * (want ? VENT_IN : VENT_OUT));
	if (!want && e.vent < 0.004) {
		e.vent = 0;
	}
}

export function stepStory(e: SEng, dtMs: number) {
	"worklet";
	const dt = Math.min(50, dtMs);
	const onCard = e.beat !== LANDING && e.seatAt < 0;
	if (onCard && e.hold < 0 && !(e.rm || e.sr || e.down)) {
		e.bar += dt;
		if (e.bar >= DUR[e.beat]) {
			goBeat(e, e.beat + 1);
		}
	}
	const b = ageB(e);
	stepVent(e, dt, b);
	if (
		onCard &&
		e.beat === BEAT.mirror &&
		b >= NAMED_AT &&
		!(e.rm || e.fired & F.named)
	) {
		e.fired |= F.named;
		e.ev |= EV.tick;
	}
	if (e.okAt >= 0 && e.aHold < 0) {
		const aa = ageAuth(e);
		if (aa >= AUTH.seated && !(e.fired & F.seated)) {
			e.fired |= F.seated;
			e.ev |= EV.seated;
		}
		if (aa >= AUTH.done && !(e.fired & F.intake)) {
			e.fired |= F.intake;
			e.ev |= EV.intake;
		}
	}
}
