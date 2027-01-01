import { describe, expect, it } from "vitest";
import { LOOSE, looseDots, placeLoose } from "@/lib/loose-dots/loose-dots";
import {
	AUTH,
	authOk,
	beginAuth,
	closeSeat,
	freshStory,
	goBeat,
	LANDING,
	OPEN,
	openSeat,
	type SEng,
	stepStory,
} from "../story/story-scene";
import { OUT } from "./dot-light";
import { freshDots, stepDots } from "./dot-sim";
import { AT, DOTS, formation, PART, SHAPE, STRIDE } from "./formations";

const forms = Object.values(SHAPE)
	.toSorted((a, b) => a - b)
	.map(formation);
const FRAME = 16;
const START = { dots: looseDots("dark"), drift: 2, scale: 1, x: 195, y: 422 };

function run(rm = false) {
	const e = freshStory(rm, LANDING, -1, false);
	e.now = 1;
	e.t0 = 1;
	e.tb = 1;
	const sim = freshDots(START);
	const play = (ms: number) => {
		for (let t = 0; t < ms; t += FRAME) {
			e.now += FRAME;
			stepStory(e, FRAME);
			stepDots(sim, e, forms);
		}
	};
	const offBy = (shape: number, max: number) => {
		let far = 0;
		for (let i = 0; i < DOTS; i++) {
			const dx = sim.out[i * OUT] - forms[shape][i * STRIDE + AT.x];
			const dy = sim.out[i * OUT + 1] - forms[shape][i * STRIDE + AT.y];
			far += Math.hypot(dx, dy) > max ? 1 : 0;
		}
		return far;
	};
	const alphaOf = (part: number) => {
		let sum = 0;
		let n = 0;
		for (let i = 0; i < DOTS; i++) {
			if (forms[SHAPE.beside][i * STRIDE + AT.part] === part) {
				sum += sim.out[i * OUT + 6];
				n += 1;
			}
		}
		return sum / n;
	};
	return { alphaOf, e, offBy, play, sim };
}

function signIn(e: SEng) {
	beginAuth(e, 1, 609);
	authOk(e);
}

describe("the dots", () => {
	it("set off from exactly where the launch cover's are, still drifting", () => {
		const { play, sim } = run();
		play(FRAME * 2);
		const cover = new Float32Array((START.dots.length / LOOSE) * 2);
		placeLoose(START.dots, START.drift + FRAME / 1000, START.scale, cover);
		const places = new Set<string>();
		for (let i = 0; i < cover.length; i += 2) {
			places.add(
				`${Math.round(cover[i] + 195)},${Math.round(cover[i + 1] + 422)}`
			);
		}
		const taken = new Set<string>();
		for (let i = 0; i < DOTS; i++) {
			taken.add(
				`${Math.round(sim.out[i * OUT])},${Math.round(sim.out[i * OUT + 1])}`
			);
		}
		expect(taken).toEqual(places);
	});

	it("spell the wordmark, then become Flux, by themselves", () => {
		const { offBy, play } = run();
		play(OPEN.flux - FRAME);
		expect(offBy(SHAPE.wordmark, 1)).toBe(0);
		play(1600);
		expect(offBy(SHAPE.flux, 6)).toBe(0);
	});

	it("don't jump when a card is left halfway through its picture", () => {
		const { e, play, sim } = run();
		play(4500);
		goBeat(e, 1);
		play(500);
		const before = sim.out.slice();
		goBeat(e, 2);
		play(FRAME);
		let jump = 0;
		for (let i = 0; i < DOTS; i++) {
			const dx = sim.out[i * OUT] - before[i * OUT];
			const dy = sim.out[i * OUT + 1] - before[i * OUT + 1];
			jump = Math.max(jump, Math.hypot(dx, dy));
		}
		expect(jump).toBeLessThan(20);
	});

	it("don't flash when your empty place is left again", () => {
		const { alphaOf, e, play } = run();
		play(4500);
		openSeat(e);
		play(2000);
		const before = alphaOf(PART.you);
		closeSeat(e);
		play(FRAME * 2);
		expect(Math.abs(alphaOf(PART.you) - before)).toBeLessThan(0.05);
	});

	it("keep your place dim until the coal lands, then light it", () => {
		const { alphaOf, e, play } = run();
		play(4500);
		openSeat(e);
		play(1500);
		expect(alphaOf(PART.you)).toBeLessThan(0.5);
		expect(alphaOf(PART.body)).toBe(1);
		signIn(e);
		play(AUTH.seated - AUTH.back + 1000);
		expect(alphaOf(PART.you)).toBe(1);
	});

	it("are in place at once under Reduce Motion, and hold still", () => {
		const { offBy, play, sim } = run(true);
		play(600);
		expect(offBy(SHAPE.flux, 0.01)).toBe(0);
		const before = sim.out.slice(0, DOTS * OUT);
		play(500);
		expect(sim.out.slice(0, DOTS * OUT)).toEqual(before);
	});
});
