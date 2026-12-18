/**
 * Factories for the Convex *components* the test backend cannot register:
 * `@convex-dev/aggregate`, `@convex-dev/rate-limiter`, `@convex-dev/action-cache`,
 * `@convex-dev/rag`, `@convex-dev/workflow`, posthog (design: issue #242).
 *
 * Each factory returns the module shape `vi.mock` should install. Apply them
 * per test file, top-of-file, never in `vitest.setup.ts` — a file that wants
 * the real module must be able to simply not call the factory:
 *
 * ```ts
 * vi.mock("../lib/aggregates", () => aggregatesMock());
 * // partial: keep the module's real constants, swap only the component
 * vi.mock("../lib/rateLimits", async (orig) => ({
 *   ...(await orig<typeof import("../lib/rateLimits")>()),
 *   ...rateLimiterMock(),
 * }));
 * ```
 *
 * Only mock what the file under test actually reaches. An unused mock is a
 * real code path silently stubbed out.
 */
import { MockEmbeddingModelV3 } from "ai/test";
import { internalAction } from "../_generated/server";

/** `convex/lib/aggregates` — writes are no-ops; nothing reads ranks back. */
export const aggregatesMock = () => ({
	rankDelete: () => Promise.resolve(),
	rankInsert: () => Promise.resolve(),
	rankReplace: () => Promise.resolve(),
	reflectionRank: {},
});

/**
 * A fixed value, or a getter read at call time. `vi.mock` factories are
 * hoisted above every `it`, so a file whose branches need different values
 * passes a getter over a `vi.hoisted` holder and sets it per test.
 */
export type Lazy<T> = T | (() => T);
const unwrap = <T>(v: Lazy<T>): T =>
	typeof v === "function" ? (v as () => T)() : v;

/**
 * The `rateLimiter` half of `convex/lib/rateLimits` — allow by default. Pass
 * `{ ok: false, retryAfter }` to exercise a rate-limited branch. Spread over
 * the real module so the limit constants stay real.
 */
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
 * A registered internal action that does nothing, to spread over a module
 * whose job is scheduled by the code under test.
 *
 * `convex-test` schedules on a real `setTimeout`, so a `runAfter(0, …)` job
 * genuinely runs — `ai/tts:generateMirrorAudio` reaches ElevenLabs the moment
 * `ELEVENLABS_VOICE_API_KEY` is present, and a job that fires after its test
 * body has finished reads whatever the *next* test set. A test that asserts
 * the enqueue must neuter the callee.
 *
 * No args validator on purpose: this stands in for several signatures, and
 * validating args it is about to ignore would only make it brittle.
 */
export const noopJob = () => internalAction({ handler: async () => null });

/** `convex/posthog` — analytics capture is fire-and-forget. */
export const posthogMock = () => ({
	posthog: { capture: () => Promise.resolve() },
});

/** `convex/revenuecat` — entitlement state. `hasPremium` stays real. */
export const revenuecatMock = (hasEntitlement: Lazy<boolean> = false) => ({
	// registerRoutes: http.ts runs it when a test fetches a route.
	revenuecat: {
		hasEntitlement: async () => unwrap(hasEntitlement),
		registerRoutes: () => undefined,
	},
});

/**
 * `convex/rag` — the search half of the shared RAG instance. Defaults to a
 * cold namespace (nothing retrieved), which is what a first-session profile
 * genuinely looks like. `searchEpisodicMemory` and `embedSessionText` stay
 * real — the embedding model is the only stand-in, so the pipeline's one
 * embed call genuinely runs against `rag.options`.
 */
export const ragMock = (
	result: {
		entries?: { entryId: string; key?: string; text: string }[];
		results?: { entryId: string; score: number }[];
	} = {},
	/** Sink for keys passed to `deleteByKeyAsync` / `deleteByKey` — pass one to assert a purge. */
	deletedKeys?: string[],
	/** Sink for `add` calls — pass one to assert what got indexed. */
	added?: { namespace: string; key: string; text: string }[],
	/** Sink for `search` calls — pass one to assert what was searched for. */
	searched?: { query: string | number[]; searchType?: string }[]
) => ({
	EPISODIC_STATUS: "n/a",
	ITEM_STATUS: "item",
	NO_GRANULAR_LABEL: "",
	NO_PRIMARY_EMOTION: "n/a",
	NO_STATUS: "n/a",
	REFLECTION_POOL_NAMESPACE: "reflection-pool",
	REPLY_STATUS: "reply",
	rag: {
		// Shaped like the real return; an embed that cost nothing.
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

/** One entry the in-memory RAG fake holds. */
export interface FakeRagEntry {
	filterValues: { name: string; value: string }[];
	key: string;
	namespace: string;
	text: string;
}

/** Lower-cased words of a text, for the fake's searches. */
const wordsOf = (text: string) =>
	new Set(text.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? []);

/** Dimension of the fake's embeddings. */
const FAKE_DIMENSION = 256;

/**
 * The fake's stand-in for meaning: a hashed bag of words, unit length, so
 * texts that share words lie close and cosine similarity behaves like the
 * real model's (1 for the same text, near 0 for unrelated ones).
 */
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

/**
 * `convex/rag` as an in-memory store: `add` keeps entries by namespace and
 * key, deletes remove them, and `search` returns the namespace's entries that
 * pass the filters, searched as `@convex-dev/rag` searches:
 * - by meaning (the default `searchType: "vector"`): a text query is embedded
 *   with `fakeEmbedding`, as `rag.options.textEmbeddingModel` embeds it for a
 *   precomputed vector, and entries come nearest first, scored by cosine
 *   similarity. A vector of another dimension scores every entry alike;
 * - by keyword (`searchType: "text"`): only entries holding a word of the
 *   query, those with rarer words first (BM25-like), scored by position as the
 *   package scores them (1 for the first, falling linearly).
 * Pass a `store` from `vi.hoisted` to seed or inspect it. The namespace id is
 * the namespace itself.
 */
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

/**
 * `convex/ai/cached` — the three `@convex-dev/action-cache` wrappers. This is
 * the provider seam for the pipeline: each `fetch` resolves to whatever the
 * test hands it, so a branch is steered by the value the model "returned"
 * rather than by a wire stub. Pass a thrown value to exercise a provider
 * outage.
 */
export const actionCacheMock = (
	results: Lazy<{
		moderation?: unknown;
		classification?: unknown;
		distilled?: unknown;
	}>
) => {
	const fetcher = (pick: (r: Record<string, unknown>) => unknown) => ({
		fetch: () => {
			// Kept async in shape: a lazy that throws rejects, as the real cache would.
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

/**
 * `convex/ai/providers/anthropic` — the articulator boundary only. Spread over
 * the real module so model ids, versions, `extractTextFromResponse` and
 * `parseClassificationResponse` stay real; only the network client is faked.
 * A getter returning an `Error` makes `messages.create` reject, which is the
 * fallback-mirror branch.
 */
export const anthropicMock = (reply: Lazy<string | Error>) => ({
	getAnthropicClient: () => ({
		messages: {
			create: () => {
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

// The workflow factory lands with the test that first reaches it — its return
// shape is only knowable against a real call site, and a guessed one stubs out
// the thing under test.
