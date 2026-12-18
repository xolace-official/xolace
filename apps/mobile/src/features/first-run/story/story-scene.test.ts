import { describe, expect, it } from "vitest";
import {
	AUTH,
	ageAuth,
	ageSpin,
	authOk,
	authReset,
	beginAuth,
	closeSeat,
	DUR,
	EV,
	freshStory,
	goBeat,
	NB,
	PROV,
	type SEng,
	stepStory,
	storySettled,
} from "./story-scene";

const FRAME = 16;

function story(now = 1000, seat = false): SEng {
	const e = freshStory(false, 0, -1, seat);
	e.now = now;
	e.t0 = now;
	e.tb = now;
	if (seat) {
		e.seatAt = now;
	}
	return e;
}

function run(e: SEng, ms: number) {
	let ev = 0;
	for (let t = 0; t < ms; t += FRAME) {
		e.now += FRAME;
		stepStory(e, FRAME);
		ev |= e.ev;
		e.ev = 0;
	}
	return ev;
}

describe("the beats", () => {
	it("stay put under VoiceOver", () => {
		const e = story();
		e.sr = true;
		run(e, DUR[0] * 2);
		expect(e.beat).toBe(0);
	});

	it("open the seat past the last beat", () => {
		const e = story();
		goBeat(e, NB - 1);
		goBeat(e, NB);
		expect(e.seatAt).toBe(e.now);
		expect(e.ev & EV.seat).toBeTruthy();
	});
});

describe("the seat", () => {
	it("can't be closed while signing in", () => {
		const e = story(1000, true);
		beginAuth(e, PROV.apple);
		closeSeat(e);
		expect(e.seatAt).toBe(1000);
	});
});

describe("signing in", () => {
	it("waits short of the sheet's return until the account is back", () => {
		const e = story(1000, true);
		beginAuth(e, PROV.google);
		expect(e.authProv).toBe(PROV.google);
		const ev = run(e, 20_000);
		expect(ageAuth(e)).toBe(AUTH.back - 1);
		expect(ageSpin(e)).toBeGreaterThan(19_000);
		expect(ev & (EV.seated | EV.intake)).toBe(0);
	});

	it("fires the seated moment and the hand-on once each", () => {
		const e = story(1000, true);
		beginAuth(e, PROV.apple);
		authOk(e);
		let count = 0;
		for (let t = 0; t < AUTH.done * 2; t += FRAME) {
			e.now += FRAME;
			stepStory(e, FRAME);
			if (e.ev & EV.intake) {
				count += 1;
			}
			e.ev = 0;
		}
		expect(count).toBe(1);
	});

	it("starts over cleanly after a cancel", () => {
		const e = story(1000, true);
		beginAuth(e, PROV.apple);
		run(e, 400);
		authReset(e);
		expect(ageAuth(e)).toBe(-1);
		expect(e.authProv).toBe(PROV.none);
		beginAuth(e, PROV.google);
		expect(e.authProv).toBe(PROV.google);
		expect(ageAuth(e)).toBe(0);
	});

	it("ignores a second tap, and a success with no tap", () => {
		const e = story(1000, true);
		authOk(e);
		expect(e.okAt).toBe(-1);
		beginAuth(e, PROV.apple);
		e.now += 300;
		beginAuth(e, PROV.google);
		expect(e.authProv).toBe(PROV.apple);
		expect(ageSpin(e)).toBe(300);
	});
});

describe("settling under Reduce Motion", () => {
	function reducedSeat() {
		const e = freshStory(true, 0, -1, true);
		e.now = 1000;
		e.t0 = 1000;
		e.tb = 1000;
		e.seatAt = 1000;
		return e;
	}

	it("wakes for a provider button and for Back", () => {
		const e = reducedSeat();
		e.now += 1600;
		beginAuth(e, PROV.google);
		expect(storySettled(e)).toBe(false);
		authReset(e);
		e.now += 1600;
		closeSeat(e);
		expect(storySettled(e)).toBe(false);
	});
});
