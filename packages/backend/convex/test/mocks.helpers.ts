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
	rankDelete: async () => {},
	rankInsert: async () => {},
	rankReplace: async () => {},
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
		reset: async () => {},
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
	posthog: { capture: async () => {} },
});

/** `convex/revenuecat` — entitlement state. `hasPremium` stays real. */
export const revenuecatMock = (hasEntitlement: Lazy<boolean> = false) => ({
	// registerRoutes: http.ts runs it when a test fetches a route.
	revenuecat: {
		hasEntitlement: async () => unwrap(hasEntitlement),
		registerRoutes: () => {},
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
	added?: { namespace: string; key: string; text: string }[]
) => ({
	EPISODIC_STATUS: "n/a",
	NO_GRANULAR_LABEL: "",
	NO_PRIMARY_EMOTION: "n/a",
	NO_STATUS: "n/a",
	REFLECTION_POOL_NAMESPACE: "reflection-pool",
	REPLY_STATUS: "reply",
	rag: {
		// Shaped like the real return; an embed that cost nothing.
		add: async (
			_ctx: unknown,
			args: { namespace: string; key: string; text: string }
		) => {
			added?.push({
				key: args.key,
				namespace: args.namespace,
				text: args.text,
			});
			return { entryId: `entry_${args.key}`, usage: { tokens: 0 } };
		},
		deleteByKey: async (_ctx: unknown, args: { key: string }) => {
			deletedKeys?.push(args.key);
		},
		deleteByKeyAsync: async (_ctx: unknown, args: { key: string }) => {
			deletedKeys?.push(args.key);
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
		search: async () => ({
			entries: result.entries ?? [],
			results: result.results ?? [],
			usage: { tokens: 0 },
		}),
	},
});

/** One entry the in-memory RAG fake holds. */
export type FakeRagEntry = {
	namespace: string;
	key: string;
	text: string;
	filterValues: { name: string; value: string }[];
};

/** Lower-cased words of a text, for the fake's keyword score. */
const wordsOf = (text: string) =>
	new Set(text.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? []);

/**
 * `convex/rag` as an in-memory store: `add` keeps entries by namespace and
 * key, deletes remove them, and `search` returns the namespace's entries that
 * pass the filters. A text query scores by the share of its words an entry
 * holds (keyword search); a vector query scores every entry alike. Pass a
 * `store` from `vi.hoisted` to seed or inspect it. The namespace id is the
 * namespace itself.
 */
export const ragFake = (store: Map<string, FakeRagEntry> = new Map()) => {
	const remove = async (
		_ctx: unknown,
		args: { key: string; namespaceId: string }
	) => {
		store.delete(`${args.namespaceId}|${args.key}`);
	};
	return {
		...ragMock(),
		rag: {
			...ragMock().rag,
			add: async (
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
				return { entryId: args.key, usage: { tokens: 0 } };
			},
			deleteByKey: remove,
			deleteByKeyAsync: remove,
			getNamespace: async (_ctx: unknown, args: { namespace: string }) =>
				[...store.values()].some((e) => e.namespace === args.namespace)
					? { namespaceId: args.namespace }
					: null,
			search: async (
				_ctx: unknown,
				args: {
					namespace: string;
					query: string | number[];
					filters?: { name: string; value: string }[];
					limit?: number;
				}
			) => {
				const asked =
					typeof args.query === "string" ? wordsOf(args.query) : null;
				const scored = [...store.values()]
					.filter(
						(e) =>
							e.namespace === args.namespace &&
							(args.filters ?? []).every((f) =>
								e.filterValues.some(
									(v) => v.name === f.name && v.value === f.value
								)
							)
					)
					.map((e) => {
						if (!asked) {
							return { e, score: 0.5 };
						}
						const held = wordsOf(e.text);
						const hits = [...asked].filter((w) => held.has(w)).length;
						return { e, score: asked.size ? hits / asked.size : 0 };
					})
					.sort((a, b) => b.score - a.score)
					.slice(0, args.limit ?? 10);
				return {
					entries: scored.map(({ e }) => ({
						entryId: e.key,
						key: e.key,
						text: e.text,
					})),
					results: scored.map(({ e, score }) => ({ entryId: e.key, score })),
					usage: { tokens: 0 },
				};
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
		fetch: async () => {
			const value = pick(unwrap(results) as Record<string, unknown>);
			if (value instanceof Error) {
				throw value;
			}
			return value;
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
			create: async () => {
				const value = unwrap(reply);
				if (value instanceof Error) {
					throw value;
				}
				return {
					content: [{ text: value, type: "text" }],
					id: "msg_test",
					usage: { input_tokens: 0, output_tokens: 0 },
				};
			},
		},
	}),
});

// The workflow factory lands with the test that first reaches it — its return
// shape is only knowable against a real call site, and a guessed one stubs out
// the thing under test.
