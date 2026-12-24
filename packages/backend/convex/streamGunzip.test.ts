"use node";

import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { decompressWebhookBody, MAX_UNCOMPRESSED_BYTES } from "./streamGunzip";

const toArrayBuffer = (buf: Buffer): ArrayBuffer => new Uint8Array(buf).buffer;

describe("decompressWebhookBody", () => {
	it("refuses a payload that expands past the cap", () => {
		const bomb = gzipSync(Buffer.alloc(MAX_UNCOMPRESSED_BYTES + 1, 0x61));
		expect(bomb.byteLength).toBeLessThan(64 * 1024);
		expect(() => decompressWebhookBody(toArrayBuffer(bomb))).toThrow();
	});
});
