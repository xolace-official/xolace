import { describe, expect, it } from "vitest";
import type { QuoteBackground } from "../quotes-model";
import { firstLayers, type Layer, layersFor, plays, settled } from "./layers";

const loop = (key: string): QuoteBackground => ({
	ink: "light",
	key,
	kind: "loop",
	name: key,
	plus: true,
	videoUrl: `https://cdn.example/${key}.mp4`,
});
const RAIN = loop("rain");
const DUNES = loop("dunes");
const SEA = loop("sea");

const pick = (layers: readonly Layer[], b: QuoteBackground) =>
	layersFor(layers, b, true);
const ids = (layers: readonly Layer[]) => layers.map((l) => l.id);
const playing = (layers: readonly Layer[]) =>
	layers.filter((_, i) => plays(layers, i, true)).map((l) => l.background.key);

describe("quote background layers (#910 follow-up: one player across the settle)", () => {
	it("keeps a settled layer's key through the next pick and its settle", () => {
		const dunes = settled(pick(firstLayers(RAIN), DUNES), 1);
		const revealing = pick(dunes, SEA);
		expect(ids(revealing)).toEqual([1, 2]);
		expect(revealing[0]).toBe(dunes[0]);
		expect(ids(settled(revealing, 2))).toEqual([2]);
	});

	it("plays only the top layer, so a reveal decodes one loop", () => {
		const revealing = pick(firstLayers(RAIN), DUNES);
		expect(playing(revealing)).toEqual(["dunes"]);
		expect(playing(settled(revealing, 1))).toEqual(["dunes"]);
		expect(plays(revealing, 1, false)).toBe(false);
	});
});
