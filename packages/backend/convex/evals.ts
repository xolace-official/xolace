import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { internalQuery } from "./_generated/server";
import {
	type ConfirmationSample,
	rankVersions,
	summarizeConfirmations,
	type TerminalState,
} from "./ai/evalMetrics";

const DEFAULT_WINDOW = 2000;
const MAX_WINDOW = 8000;
const MAX_PER_VERSION = 8000;

function toSample(session: Doc<"sessions">): ConfirmationSample | null {
	const state = session.confirmationState;
	const version = session.mirrorModelVersion;
	if (!(state && version)) {
		return null;
	}
	return {
		companion: session.talkCompanionVersion ?? null,
		state: state as TerminalState,
		tone: session.toneUsed ?? null,
		version,
	};
}

export const confirmationRateByVersion = internalQuery({
	args: {
		limit: v.optional(v.number()),
		sinceMs: v.optional(v.number()),
	},
	handler: async (ctx, args) => {
		const limit = Math.min(args.limit ?? DEFAULT_WINDOW, MAX_WINDOW);

		const rows = await ctx.db
			.query("sessions")
			.withIndex("by_date", (q) =>
				args.sinceMs === undefined ? q : q.gte("createdAt", args.sinceMs)
			)
			.order("desc")
			.take(limit);

		const samples = rows
			.map(toSample)
			.filter((s): s is ConfirmationSample => s !== null);

		const summary = summarizeConfirmations(samples);
		return {
			judged: summary.overall.judged,
			ranking: rankVersions(summary.byVersion),
			sampled: rows.length,
			summary,
			truncated: rows.length === limit,
		};
	},
});

export const confirmationRateForVersions = internalQuery({
	args: {
		perVersionLimit: v.optional(v.number()),
		versions: v.array(v.string()),
	},
	handler: async (ctx, args) => {
		const cap = Math.min(
			args.perVersionLimit ?? MAX_PER_VERSION,
			MAX_PER_VERSION
		);

		const samples: ConfirmationSample[] = [];
		const truncated: string[] = [];
		for (const version of new Set(args.versions)) {
			const rows = await ctx.db
				.query("sessions")
				.withIndex("by_model_version", (q) =>
					q.eq("mirrorModelVersion", version)
				)
				.take(cap);
			if (rows.length === cap) {
				truncated.push(version);
			}
			for (const row of rows) {
				const s = toSample(row);
				if (s) {
					samples.push(s);
				}
			}
		}

		const summary = summarizeConfirmations(samples);
		return {
			judged: summary.overall.judged,
			ranking: rankVersions(summary.byVersion),
			summary,
			truncated,
		};
	},
});
