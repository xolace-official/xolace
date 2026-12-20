import { v } from "convex/values";
import { internalMutation, type MutationCtx } from "../_generated/server";
import { assertSha256 } from "../admin/uploads";
import type { CompareScope } from "./plan";
import type { DropRecord } from "./records";

/**
 * The browser encodes WebP with jSquash and the ingest scripts with sharp: the
 * same source makes different bytes, so a different R2 key.
 */

const WEBP_KEY = /\/([0-9a-f]{64})\.webp$/;

const findPair = (
	db: MutationCtx["db"],
	webpSha256: string,
	sourceSha256: string
) =>
	db
		.query("image_sources")
		.withIndex("by_webpSha256_and_sourceSha256", (q) =>
			q.eq("webpSha256", webpSha256).eq("sourceSha256", sourceSha256)
		)
		.first();

async function notePair(
	db: MutationCtx["db"],
	webpSha256: string,
	sourceSha256: string
) {
	assertSha256(webpSha256);
	assertSha256(sourceSha256);
	if (!(await findPair(db, webpSha256, sourceSha256))) {
		await db.insert("image_sources", { sourceSha256, webpSha256 });
	}
}

export async function unlessSameSource(
	scope: CompareScope,
	d: DropRecord,
	storedKey: string | undefined
): Promise<DropRecord> {
	const source = d.image?.sourceSha256;
	if (!(d.image && source)) {
		return d;
	}
	assertSha256(source);
	const { db } = scope.ctx;
	const storedSha = storedKey ? WEBP_KEY.exec(storedKey)?.[1] : undefined;
	const dropped = d.image.webp.map((w) => w.sha256);
	if (
		storedSha &&
		!dropped.includes(storedSha) &&
		(await findPair(db, storedSha, source))
	) {
		return { ...d, image: undefined };
	}
	for (const webpSha256 of dropped) {
		await notePair(db, webpSha256, source);
	}
	return d;
}

export const note = internalMutation({
	args: {
		pairs: v.array(
			v.object({ sourceSha256: v.string(), webpSha256: v.string() })
		),
	},
	handler: async (ctx, { pairs }) => {
		for (const { sourceSha256, webpSha256 } of pairs) {
			await notePair(ctx.db, webpSha256, sourceSha256);
		}
		return null;
	},
	returns: v.null(),
});
