import { MockEmbeddingModelV3 } from "ai/test";
import { internalAction, type MutationCtx } from "../_generated/server";
import type { CheckedKey } from "../chat/core/checked";
import { releaseMessage } from "../chat/core/delivery";
import { releaseEdit } from "../chat/core/edits";

export const aggregatesMock = () => ({
	rankDelete: () => Promise.resolve(),
	rankInsert: () => Promise.resolve(),
	rankReplace: () => Promise.resolve(),
	reflectionRank: {},
});

export type Lazy<T> = T | (() => T);
const unwrap = <T>(v: Lazy<T>): T =>
	typeof v === "function" ? (v as () => T)() : v;

export const rateLimiterMock = (
	limit: Lazy<{ ok: boolean; retryAfter?: number }> = { ok: true }
) => ({
	rateLimiter: {
		check: async () => unwrap(limit),
		limit: async () => unwrap(limit),
		reset: () => Promise.resolve(),
	},
});

/**
 * `convex-test` schedules on a real `setTimeout`, so a `runAfter(0, …)` job
 * genuinely runs. A test that asserts the enqueue must neuter the callee.
 */
export const noopJob = () => internalAction({ handler: async () => null });

/** `chat/moderation/check` with every message let through as it is sent. */
export const chatCheckMock = async <Check extends object>(
	original: () => Promise<Check>
) => ({
	...(await original()),
	startCheck: (ctx: MutationCtx, { editId, itemId }: CheckedKey) =>
		editId
			? releaseEdit(ctx, editId, Date.now())
			: releaseMessage(ctx, itemId, Date.now()),
});

export const posthogMock = () => ({
	posthog: { capture: () => Promise.resolve() },
});

export const revenuecatMock = (hasEntitlement: Lazy<boolean> = false) => ({
	revenuecat: {
		hasEntitlement: async () => unwrap(hasEntitlement),
		registerRoutes: () => undefined,
	},
});

export const ragMock = (
	result: {
		entries?: { entryId: string; key?: string; text: string }[];
		results?: { entryId: string; score: number }[];
	} = {},
	deletedKeys?: string[],
	added?: { namespace: string; key: string; text: string }[],
	searched?: { query: string | number[]; searchType?: string }[]
) => ({
	EPISODIC_STATUS: "n/a",
	ITEM_STATUS: "item",
	KIT_TOOL_LABEL: "kit_tool",
	KIT_TOOL_STATUS: "kit_tool",
	NO_GRANULAR_LABEL: "",
	NO_PRIMARY_EMOTION: "n/a",
	NO_STATUS: "n/a",
	REFLECTION_POOL_NAMESPACE: "reflection-pool",
	REPLY_STATUS: "reply",
	rag: {
		add: (
			_ctx: unknown,
			args: { namespace: string; key: string; text: string }
		) => {
			added?.push({
				key: args.key,
				namespace: args.namespace,
				text: args.text,
			});
			return Promise.resolve({
				entryId: `entry_${args.key}`,
				usage: { tokens: 0 },
			});
		},
		deleteByKey: (_ctx: unknown, args: { key: string }) => {
			deletedKeys?.push(args.key);
			return Promise.resolve();
		},
		deleteByKeyAsync: (_ctx: unknown, args: { key: string }) => {
			deletedKeys?.push(args.key);
			return Promise.resolve();
		},
		getNamespace: async () => ({ namespaceId: "ns_test" }),
		options: {
			embeddingDimension: 1,
			textEmbeddingModel: new MockEmbeddingModelV3({
				doEmbed: async ({ values }) => ({
					embeddings: values.map(() => [0]),
					warnings: [],
				}),
			}),
		},
		search: (
			_ctx: unknown,
			args: { query: string | number[]; searchType?: string }
		) => {
			searched?.push({ query: args.query, searchType: args.searchType });
			return Promise.resolve({
				entries: result.entries ?? [],
				results: result.results ?? [],
				usage: { tokens: 0 },
			});
		},
	},
	TOOL_LABEL: "tool",
});

export interface FakeRagEntry {
	filterValues: { name: string; value: string }[];
	key: string;
	namespace: string;
	text: string;
}

const wordsOf = (text: string) =>
	new Set(text.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? []);

const FAKE_DIMENSION = 256;

function fakeEmbedding(text: string): number[] {
	const vector = new Array<number>(FAKE_DIMENSION).fill(0);
	for (const word of wordsOf(text)) {
		let h = 0;
		for (const c of word) {
			h = (h * 31 + c.charCodeAt(0)) >>> 0;
		}
		vector[h % FAKE_DIMENSION] = (vector[h % FAKE_DIMENSION] ?? 0) + 1;
	}
	const norm = Math.hypot(...vector) || 1;
	return vector.map((x) => x / norm);
}

const cosine = (a: number[], b: number[]) =>
	a.reduce((sum, x, i) => sum + x * (b[i] ?? 0), 0);

export const ragFake = (store: Map<string, FakeRagEntry> = new Map()) => {
	const remove = (
		_ctx: unknown,
		args: { key: string; namespaceId: string }
	) => {
		store.delete(`${args.namespaceId}|${args.key}`);
		return Promise.resolve();
	};
	const byKeyword = (entries: FakeRagEntry[], query: string) => {
		const asked = wordsOf(query);
		const held = entries.map((e) => ({ e, words: wordsOf(e.text) }));
		const idf = (w: string) =>
			Math.log(1 + held.length / held.filter((h) => h.words.has(w)).length);
		return held
			.map(({ e, words }) => ({
				e,
				weight: [...asked]
					.filter((w) => words.has(w))
					.reduce((sum, w) => sum + idf(w), 0),
			}))
			.filter((h) => h.weight > 0)
			.sort((a, b) => b.weight - a.weight)
			.map(({ e }) => e);
	};
	return {
		...ragMock(),
		rag: {
			...ragMock().rag,
			add: (
				_ctx: unknown,
				args: Omit<FakeRagEntry, "filterValues"> & {
					filterValues?: FakeRagEntry["filterValues"];
				}
			) => {
				store.set(`${args.namespace}|${args.key}`, {
					filterValues: args.filterValues ?? [],
					key: args.key,
					namespace: args.namespace,
					text: args.text,
				});
				return Promise.resolve({ entryId: args.key, usage: { tokens: 0 } });
			},
			deleteByKey: remove,
			deleteByKeyAsync: remove,
			getNamespace: async (_ctx: unknown, args: { namespace: string }) =>
				[...store.values()].some((e) => e.namespace === args.namespace)
					? { namespaceId: args.namespace }
					: null,
			options: {
				embeddingDimension: FAKE_DIMENSION,
				textEmbeddingModel: new MockEmbeddingModelV3({
					doEmbed: async ({ values }) => ({
						embeddings: values.map((value) => fakeEmbedding(String(value))),
						warnings: [],
					}),
				}),
			},
			search: (
				_ctx: unknown,
				args: {
					namespace: string;
					query: string | number[];
					filters?: { name: string; value: string }[];
					limit?: number;
					searchType?: "vector" | "text" | "hybrid";
				}
			) => {
				const inReach = [...store.values()].filter(
					(e) =>
						e.namespace === args.namespace &&
						// Filters are OR'd, as the package ORs them: an entry
						// matching any one of them is in reach.
						(!args.filters?.length ||
							args.filters.some((f) =>
								e.filterValues.some(
									(v) => v.name === f.name && v.value === f.value
								)
							))
				);
				const limit = args.limit ?? 10;
				let scored: { e: FakeRagEntry; score: number }[];
				if (args.searchType === "text") {
					if (typeof args.query !== "string") {
						return Promise.reject(
							new Error('searchType "text" requires a string query.')
						);
					}
					const found = byKeyword(inReach, args.query).slice(0, limit);
					scored = found.map((e, i) => ({
						e,
						score: (found.length - i) / found.length,
					}));
				} else {
					const asked =
						typeof args.query === "string"
							? fakeEmbedding(args.query)
							: args.query;
					scored = inReach
						.map((e) => ({
							e,
							score:
								asked.length === FAKE_DIMENSION
									? cosine(asked, fakeEmbedding(e.text))
									: 0.5,
						}))
						.sort((a, b) => b.score - a.score)
						.slice(0, limit);
				}
				return Promise.resolve({
					entries: scored.map(({ e }) => ({
						entryId: e.key,
						key: e.key,
						text: e.text,
					})),
					results: scored.map(({ e, score }) => ({ entryId: e.key, score })),
					usage: { tokens: 0 },
				});
			},
		},
	};
};

export const actionCacheMock = (
	results: Lazy<{
		moderation?: unknown;
		classification?: unknown;
		distilled?: unknown;
	}>
) => {
	const fetcher = (pick: (r: Record<string, unknown>) => unknown) => ({
		fetch: () => {
			try {
				const value = pick(unwrap(results) as Record<string, unknown>);
				if (value instanceof Error) {
					return Promise.reject(value);
				}
				return Promise.resolve(value);
			} catch (error) {
				return Promise.reject(error);
			}
		},
	});
	return {
		classifierCache: fetcher((r) => r.classification),
		distillerCache: fetcher((r) => r.distilled),
		moderationCache: fetcher((r) => r.moderation),
	};
};

export const anthropicMock = (
	reply: Lazy<string | Error>,
	asked: (system: string) => void = () => undefined
) => ({
	getAnthropicClient: () => ({
		messages: {
			create: (request?: { system: string }) => {
				if (request) {
					asked(request.system);
				}
				const value = unwrap(reply);
				if (value instanceof Error) {
					return Promise.reject(value);
				}
				return Promise.resolve({
					content: [{ text: value, type: "text" }],
					id: "msg_test",
					usage: { input_tokens: 0, output_tokens: 0 },
				});
			},
		},
	}),
});

/** For what deletes an account: the push component isn't there in a test. */
export const pushNotificationsMock = async (
	original: () => Promise<typeof import("../lib/pushNotifications")>
) => ({
	...(await original()),
	profilePushDevices: async () => [],
	pushNotifications: { removeToken: async () => null },
});
