"use node";

import { gunzipSync } from "node:zlib";
import { v } from "convex/values";
import { internalAction } from "./_generated/server";

export const MAX_UNCOMPRESSED_BYTES = 2 * 1024 * 1024;

export function decompressWebhookBody(body: ArrayBuffer): string {
	return gunzipSync(Buffer.from(body), {
		maxOutputLength: MAX_UNCOMPRESSED_BYTES,
	}).toString("utf8");
}

export const gunzip = internalAction({
	args: { body: v.bytes() },
	handler: async (_ctx, args) => decompressWebhookBody(args.body),
	returns: v.string(),
});
