/**
 * Splitting detailed compose's `multipart/mixed` body (`parseDetailed`).
 * Failure modes: a title in UTF-8 (`Café`, Japanese) comes back mangled
 * because the JSON part was read one byte per character; the MP3 bytes
 * shift when the JSON before them holds multi-byte characters.
 */
import { describe, expect, it } from "vitest";
import { parseDetailed, wordTimestampsOf } from "./provider";

const BOUNDARY = "b0undary42";

function body(json: unknown, audio: Uint8Array) {
	const enc = new TextEncoder();
	const head = enc.encode(
		`--${BOUNDARY}\r\nContent-Type: application/json\r\n\r\n${JSON.stringify(json)}\r\n--${BOUNDARY}\r\nContent-Type: audio/mpeg\r\n\r\n`
	);
	const tail = enc.encode(`\r\n--${BOUNDARY}--\r\n`);
	const out = new Uint8Array(head.length + audio.length + tail.length);
	out.set(head, 0);
	out.set(audio, head.length);
	out.set(tail, head.length + audio.length);
	return out;
}

describe("parseDetailed", () => {
	it("reads a non-ASCII title as UTF-8 and keeps the MP3 bytes whole", () => {
		const audio = new Uint8Array([0xff, 0xfb, 0x90, 0x64, 0xc3, 0xa9, 0x00]);
		const { json, audio: out } = parseDetailed(
			body({ song_metadata: { title: "Café 雨の窓" } }, audio),
			`multipart/mixed; boundary=${BOUNDARY}`
		);
		expect(json.song_metadata).toEqual({ title: "Café 雨の窓" });
		expect([...out]).toEqual([...audio]);
	});
});

/**
 * Word timestamps (#1000), as detailed compose sent them on 2026-12-04:
 * `words_timestamps: [{ word, start_ms, end_ms }]`. Failure modes: a
 * malformed item breaks the whole piece; an instrumental with none stores
 * an empty list instead of nothing.
 */
describe("wordTimestampsOf", () => {
	it("reads each sung word with its start and end in ms", () => {
		expect(
			wordTimestampsOf([
				{ end_ms: 11_060, start_ms: 10_000, word: "Morning" },
				{ end_ms: 11_680, start_ms: 11_220, word: "finds" },
			])
		).toEqual([
			{ endMs: 11_060, startMs: 10_000, word: "Morning" },
			{ endMs: 11_680, startMs: 11_220, word: "finds" },
		]);
	});

	it("drops an item it can't read and keeps the rest", () => {
		expect(
			wordTimestampsOf([
				{ start_ms: 1, word: "no end" },
				"oops",
				{ end_ms: 900, start_ms: 400, word: "kept" },
			])
		).toEqual([{ endMs: 900, startMs: 400, word: "kept" }]);
	});

	it("is nothing at all when none came", () => {
		expect(wordTimestampsOf(undefined)).toBeUndefined();
		expect(wordTimestampsOf(null)).toBeUndefined();
		expect(wordTimestampsOf([])).toBeUndefined();
	});
});
