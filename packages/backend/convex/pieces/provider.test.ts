/**
 * Splitting detailed compose's `multipart/mixed` body (`parseDetailed`).
 * Failure modes: a title in UTF-8 (`Café`, Japanese) comes back mangled
 * because the JSON part was read one byte per character; the MP3 bytes
 * shift when the JSON before them holds multi-byte characters.
 */
import { describe, expect, it } from "vitest";
import { parseDetailed } from "./provider";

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
