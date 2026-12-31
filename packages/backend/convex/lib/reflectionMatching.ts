import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import type { NotOwn } from "./reflectionAuthor";
import { emotionFamily, isUnread } from "./understandingVocab";

type Reflection = Doc<"reflections">;

const OWN_ROWS_SKIPPED_MAX = 50;

export async function takeKept(
	rows: AsyncIterable<Reflection>,
	n: number,
	notOwn: NotOwn
): Promise<Reflection[]> {
	const kept: Reflection[] = [];
	if (n <= 0) {
		return kept;
	}
	let skipped = 0;
	for await (const r of rows) {
		if (notOwn(r)) {
			kept.push(r);
			if (kept.length >= n) {
				break;
			}
		} else {
			skipped += 1;
			if (skipped >= OWN_ROWS_SKIPPED_MAX) {
				break;
			}
		}
	}
	return kept;
}

export async function loadSemanticMatches(
	ctx: QueryCtx,
	session: Doc<"sessions">,
	notOwn: NotOwn
): Promise<Reflection[]> {
	if (!session.semanticMatchIds?.length) {
		return [];
	}
	const docs = await Promise.all(
		session.semanticMatchIds.map((id) => ctx.db.get("reflections", id))
	);
	return docs.filter(
		(r): r is Reflection => r !== null && r.status === "active" && notOwn(r)
	);
}

const CASCADE_READ = 10;
/** How far apart two intensities, out of 10, still count as similar. */
export const SIMILAR_INTENSITY = 3;

export async function matchByTags(
	ctx: QueryCtx,
	sessionId: Doc<"sessions">["_id"],
	notOwn: NotOwn
): Promise<Reflection[]> {
	const metadata = await ctx.db
		.query("emotional_metadata")
		.withIndex("by_session", (q) => q.eq("sessionId", sessionId))
		.unique();

	if (!metadata || isUnread(metadata)) {
		return [];
	}

	const reflections = await takeKept(
		ctx.db
			.query("reflections")
			.withIndex("by_granular", (q) =>
				q
					.eq("granularLabel", metadata.granularLabel ?? undefined)
					.eq("status", "active")
			),
		CASCADE_READ,
		notOwn
	);

	if (reflections.length < 3) {
		const [emotion, ...parents] = emotionFamily(metadata.primaryEmotion);
		const broadMatches = [
			...(await takeKept(
				ctx.db
					.query("reflections")
					.withIndex("by_emotion", (q) =>
						q.eq("primaryEmotion", emotion).eq("status", "active")
					),
				CASCADE_READ,
				notOwn
			)),
			...(parents.length > 0
				? await takeKept(
						ctx.db
							.query("reflections")
							.withIndex("by_granular", (q) =>
								q.eq("granularLabel", emotion).eq("status", "active")
							),
						CASCADE_READ,
						notOwn
					)
				: []),
		];
		for (const parent of parents) {
			broadMatches.push(
				...(await takeKept(
					ctx.db
						.query("reflections")
						.withIndex("by_emotion", (q) =>
							q.eq("primaryEmotion", parent).eq("status", "active")
						),
					CASCADE_READ,
					notOwn
				))
			);
		}

		const existingIds = new Set(reflections.map((r) => r._id));
		for (const match of broadMatches) {
			if (!existingIds.has(match._id)) {
				existingIds.add(match._id);
				reflections.push(match);
			}
		}
	}

	return reflections.filter(
		(r) => Math.abs(r.intensity - metadata.intensity) <= SIMILAR_INTENSITY
	);
}
