// @vitest-environment edge-runtime
import { makeFunctionReference } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import { r2 } from "../ai/paths/audioTracks";
import {
	asAdmin,
	asUnauthed,
	asUser,
	makeIdentity,
} from "../test/harness.helpers";

const LEADING_DOT_SLASH = /^\.\//;
const TS_EXTENSION = /\.ts$/;

// Writes schedule index jobs; on fake timers they never run. R2 is faked at
// the `r2` seam: signing needs credentials and deletes run in a component.
beforeEach(() => {
	vi.useFakeTimers();
	vi.spyOn(r2, "getUrl").mockImplementation(
		async (key) => `https://r2.test/${key}`
	);
	vi.spyOn(r2, "generateUploadUrl").mockImplementation(async (key) => ({
		key: key ?? "random",
		url: `https://r2.test/put/${key}`,
	}));
	vi.spyOn(r2, "deleteObject").mockResolvedValue(undefined);
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

const SHA = "a".repeat(64);
const OTHER_SHA = "b".repeat(64);
const THUMB = { sha256: SHA, thumbhash: "1QcSHQRnh493V4dIh4eXh1h4kJUI" };

const NOT_AUTHENTICATED = /not_authenticated|Not authenticated/;
const FORBIDDEN = /forbidden|Admin role required/;

const EVENT = {
	body: "x",
	endDate: "2026-06-30",
	priority: 1,
	startDate: "2026-06-01",
	title: "x",
};

const SAMPLE_ARGS: Record<string, Record<string, unknown>> = {
	"admin/appVersion:get": {},
	"admin/appVersion:setMinimum": { minimum: "1.20.0", platform: "ios" },
	"admin/audio:create": {
		audio: { durationSec: 1, key: "x", sha256: "x" },
		family: "music",
		slug: "x",
		thumb: { sha256: "x", thumbhash: "x" },
		title: "x",
		topic: "x",
	},
	"admin/audio:list": {},
	"admin/audio:markSafetyReviewed": { slug: "x" },
	"admin/audio:measureWaveform": { slug: "x" },
	"admin/audio:media": { linkWindow: 0, slug: "x" },
	"admin/audio:publish": { slug: "x" },
	"admin/audio:replaceAudio": {
		durationSec: 1,
		key: "x",
		sha256: "x",
		slug: "x",
	},
	"admin/audio:replaceThumb": {
		slug: "x",
		thumb: { sha256: "x", thumbhash: "x" },
	},
	"admin/audio:replaceTopicCover": {
		slug: "x",
		thumb: { sha256: "x", thumbhash: "x" },
	},
	"admin/audio:retire": { slug: "x" },
	"admin/audio:save": {
		slug: "x",
		track: { featured: false, tags: [], title: "x", topic: "x" },
	},
	"admin/audio:topics": { linkWindow: 0 },
	"admin/credits:flaggedUsers": {},
	"admin/credits:grantGoodwill": {
		credits: 60,
		profileId: "1emotional_profiles",
		reason: "x",
		requestId: "x",
	},
	"admin/credits:talkUsage": { now: 0 },
	"admin/credits:userCredits": { lookup: "user_x", now: 0 },
	"admin/escalations:get": { eventId: "1escalation_events" },
	"admin/escalations:list": {
		paginationOpts: { cursor: null, numItems: 1 },
	},
	"admin/escalations:markReviewed": { eventId: "1escalation_events" },
	"admin/gifts:byCode": { code: "K7QX-29PM" },
	"admin/gifts:cancel": { giftId: "1gifts" },
	"admin/gifts:ofProfile": { profileId: "1emotional_profiles" },
	"admin/hubs:cover": { linkWindow: 0, slug: "x" },
	"admin/hubs:create": { slug: "x", title: "x" },
	"admin/hubs:list": {},
	"admin/hubs:publish": { slug: "x" },
	"admin/hubs:replaceCover": { sha256: "x", slug: "x", thumbhash: "x" },
	"admin/hubs:retire": { slug: "x" },
	"admin/hubs:save": { intro: "", items: [], slug: "x", title: "x" },
	"admin/imports:apply": { number: 1 },
	"admin/imports:compare": { files: "", records: [], target: "library" },
	"admin/imports:discard": { number: 1 },
	"admin/imports:get": { number: 1 },
	"admin/imports:list": {},
	// convex-test reads an id's table from its suffix.
	"admin/imports:retry": { itemId: "1import_items", number: 1 },
	"admin/imports:setSkipped": { itemIds: [], number: 1, skipped: true },
	"admin/imports:uploaded": { number: 1 },
	"admin/kitEntry:content": {},
	"admin/kitEntry:enter": {
		coverKey: "x",
		forWhen: "x",
		items: [],
		name: "x",
		needs: [],
	},
	"admin/kitEntry:enterVersion": {
		coverKey: "x",
		forWhen: "x",
		from: "1kit_versions",
		items: [],
		kitId: "1kits",
		name: "x",
		needs: [],
	},
	"admin/kitEntry:withdraw": { kitId: "1kits" },
	"admin/kitRemixes:list": { kitId: "1kits" },
	"admin/kitReports:delist": { kitId: "1kits" },
	"admin/kitReports:dismiss": { caseId: "1kit_report_cases" },
	"admin/kitReports:listCases": {},
	"admin/kitReports:openCase": { caseId: "x" },
	"admin/kitReports:relist": { kitId: "1kits" },
	"admin/kitReports:uphold": { caseId: "1kit_report_cases" },
	"admin/kitShelf:addNeed": { label: "x", slug: "x" },
	"admin/kitShelf:get": {},
	"admin/kitShelf:retagKit": { kitId: "1kits", needs: ["x"] },
	"admin/kitShelf:setNeedOrder": { slugs: [] },
	"admin/kitShelf:setOrder": { kitIds: [] },
	"admin/kitShelf:setSeasonPick": { kitIds: [] },
	"admin/kitShelf:setSection": { line: "x", title: "x" },
	"admin/kitShelf:updateNeed": { slug: "x" },
	"admin/kits:decide": {
		outcome: "approved",
		reviewId: "1kit_reviews",
		rulesVersion: "1",
	},
	"admin/kits:get": { kitId: "x" },
	"admin/kits:list": {},
	"admin/kits:listQueue": {},
	"admin/kits:openReview": { reviewId: "x" },
	"admin/kits:workload": { now: 0, since: 0 },
	"admin/kitTakedowns:lift": { kitId: "1kits" },
	"admin/kitTakedowns:pause": { kitId: "1kits" },
	"admin/kitTakedowns:takeDown": { kitId: "1kits", reason: "illegal" },
	"admin/kitWatch:list": {
		kind: "crisis",
		now: 0,
		paginationOpts: { cursor: null, numItems: 1 },
	},
	"admin/letters:decide": { decision: "dismiss", reviewId: "1letter_reviews" },
	"admin/letters:liftPause": { pauseRef: "1letter_profiles" },
	"admin/letters:listPauses": {},
	"admin/letters:listQueue": { paginationOpts: { cursor: null, numItems: 1 } },
	"admin/letters:openReview": { reviewId: "1letter_reviews" },
	"admin/letters:pauseSender": { reviewId: "1letter_reviews" },
	"admin/library:bodies": {},
	"admin/library:create": {
		kind: "advice",
		primarySubject: "x",
		slug: "x",
		title: "x",
	},
	"admin/library:list": {},
	"admin/library:markSafetyReviewed": { slug: "x" },
	"admin/library:publish": { slug: "x" },
	"admin/library:recordConsent": { slug: "x" },
	"admin/library:retire": { slug: "x" },
	"admin/library:save": {
		credits: [],
		entry: { dek: "", primarySubject: "x", title: "x" },
		facets: {},
		markdown: "",
		slug: "x",
	},
	"admin/makeSettings:get": {},
	"admin/makeSettings:setCeiling": { minutes: 10 },
	"admin/makeSettings:setOn": { on: false },
	"admin/memoryBackfill:backfill": { backfillId: "1memory_backfills" },
	"admin/memoryBackfill:pauseBackfill": { backfillId: "1memory_backfills" },
	"admin/memoryBackfill:planBackfill": { clerkUserIds: ["user_x"] },
	"admin/memoryBackfill:recentBackfills": {},
	"admin/memoryBackfill:resumeBackfill": { backfillId: "1memory_backfills" },
	"admin/memoryBackfill:startBackfill": { backfillId: "1memory_backfills" },
	"admin/memoryCost:memoryCostByTierAndFeature": { now: 0 },
	"admin/memoryCost:userMemoryCost": { lookup: "user_x", now: 0 },
	"admin/memoryView:viewUserMemory": { clerkUserId: "user_x" },
	"admin/monthlyEvents:create": { ...EVENT, slug: "x" },
	"admin/monthlyEvents:generateImageUploadUrl": {},
	"admin/monthlyEvents:list": {},
	"admin/monthlyEvents:remove": { slug: "x" },
	"admin/monthlyEvents:removeImage": { slug: "x" },
	"admin/monthlyEvents:save": { ...EVENT, slug: "x" },
	"admin/monthlyEvents:setImage": { imageStorageId: "1_storage", slug: "x" },
	"admin/outreachChannels:listChannelConfigs": {},
	"admin/outreachChannels:setChannelConfig": {
		channel: "telegram",
		enabled: false,
		plan: "free",
	},
	"admin/outreachView:viewUserOutreach": { clerkUserId: "user_x" },
	"admin/pieces:makerPieces": { profileId: "1emotional_profiles" },
	"admin/pieces:usage": { now: 0 },
	"admin/productFeedback:contactEmail": { feedbackId: "1product_feedback" },
	"admin/productFeedback:get": { feedbackId: "1product_feedback" },
	"admin/productFeedback:list": {
		paginationOpts: { cursor: null, numItems: 1 },
	},
	"admin/productFeedback:setStatus": {
		feedbackId: "1product_feedback",
		status: "resolved",
	},
	"admin/searchIndex:removeStale": { index: "exercises" },
	"admin/searchIndex:start": { index: "exercises" },
	"admin/searchIndex:status": {},
	"admin/sources:create": { slug: "x", source: source() },
	"admin/sources:list": {},
	"admin/sources:save": { slug: "x", source: source() },
	"admin/uploads:audioUploadUrl": { ext: "mp3", family: "music", slug: "x" },
	"admin/uploads:discardAudio": { key: "x" },
	"admin/uploads:imageUploadUrl": { sha256: "x", use: "thumb" },
};

interface Registered {
	isAction?: boolean;
	isMutation?: boolean;
	isPublic?: boolean;
	isQuery?: boolean;
}

function publicAdminFunctions() {
	const modules = import.meta.glob<Record<string, unknown>>(
		["./*.ts", "!./*.test.ts"],
		{ eager: true }
	);
	const found: { kind: "query" | "mutation" | "action"; path: string }[] = [];
	for (const [file, exports] of Object.entries(modules)) {
		if (file.includes(".test.")) {
			continue;
		}
		const module = file
			.replace(LEADING_DOT_SLASH, "admin/")
			.replace(TS_EXTENSION, "");
		for (const [name, fn] of Object.entries(exports)) {
			const f = fn as Registered | null | undefined;
			if (!f?.isPublic) {
				continue;
			}
			let kind: "query" | "mutation" | "action" = "action";
			if (f.isQuery) {
				kind = "query";
			} else if (f.isMutation) {
				kind = "mutation";
			}
			found.push({ kind, path: `${module}:${name}` });
		}
	}
	return found;
}

function call(
	t: ReturnType<typeof asUser> | ReturnType<typeof asUnauthed>,
	kind: "query" | "mutation" | "action",
	path: string
) {
	const args = SAMPLE_ARGS[path];
	if (kind === "query") {
		return t.query(makeFunctionReference<"query">(path), args);
	}
	if (kind === "mutation") {
		return t.mutation(makeFunctionReference<"mutation">(path), args);
	}
	return t.action(makeFunctionReference<"action">(path), args);
}

describe("admin guard", () => {
	const fns = publicAdminFunctions();

	it("has sample args for every public admin function", () => {
		expect(fns.map((f) => f.path).sort()).toEqual(
			Object.keys(SAMPLE_ARGS).sort()
		);
	});

	it.each(fns)("$path rejects anonymous callers", async ({ kind, path }) => {
		await expect(call(asUnauthed(), kind, path)).rejects.toThrow(
			NOT_AUTHENTICATED
		);
	});

	it.each(fns)("$path rejects signed-in non-admins", async ({ kind, path }) => {
		await expect(call(asUser(), kind, path)).rejects.toThrow(FORBIDDEN);
	});
});

function source(extra: Partial<Doc<"library_sources">> = {}) {
	return {
		attributionText: "Contains public sector information (OGL v3.0)",
		dropBrandingIfAdapted: true,
		licence: "OGL v3.0",
		name: "NHS",
		permission: "not_required" as const,
		...extra,
	};
}

const credit = { pageTitle: "Panic disorder", source: "nhs" };

type Admin = ReturnType<typeof asAdmin>;

async function entryRow(t: Admin, slug: string) {
	const rows = await t.query(api.admin.library.list, {});
	const row = rows.find((r) => r.slug === slug);
	if (!row) {
		throw new Error(`no row ${slug}`);
	}
	return row;
}

async function withExplainer() {
	const t = asAdmin();
	await t.mutation(api.admin.sources.create, { slug: "nhs", source: source() });
	await t.mutation(api.admin.library.create, {
		kind: "explainer",
		primarySubject: "anxiety",
		slug: "what-is-panic",
		title: "What is panic?",
	});
	await t.mutation(api.admin.library.save, {
		credits: [credit],
		entry: {
			dek: "A short guide",
			primarySubject: "anxiety",
			title: "What is panic?",
		},
		facets: { emotion: ["anxiety"] },
		markdown: "Panic is a rush of fear.",
		slug: "what-is-panic",
	});
	return t;
}

describe("admin/library", () => {
	it("won't publish an entry with an empty body", async () => {
		const t = await withExplainer();
		await t.mutation(api.admin.library.create, {
			kind: "advice",
			primarySubject: "anxiety",
			slug: "blank",
			title: "Blank",
		});
		await t.mutation(api.admin.library.save, {
			credits: [credit],
			entry: { dek: "Nothing yet", primarySubject: "anxiety", title: "Blank" },
			facets: {},
			markdown: "  ",
			slug: "blank",
		});
		await expect(
			t.mutation(api.admin.library.publish, { slug: "blank" })
		).rejects.toThrow("needs a body");
	});

	it("keeps an explainer down until its body is safety-reviewed", async () => {
		const t = await withExplainer();
		await expect(
			t.mutation(api.admin.library.publish, { slug: "what-is-panic" })
		).rejects.toThrow("safetyReviewedAt");

		await t.mutation(api.admin.library.markSafetyReviewed, {
			slug: "what-is-panic",
		});
		await t.mutation(api.admin.library.publish, { slug: "what-is-panic" });
		const live = await entryRow(t, "what-is-panic");
		expect(live.active).toBe(true);
		expect(live.publishedAt).toBeTypeOf("number");
	});

	it("won't change a live explainer's body, since the edit drops its review", async () => {
		const t = await withExplainer();
		await t.mutation(api.admin.library.markSafetyReviewed, {
			slug: "what-is-panic",
		});
		await t.mutation(api.admin.library.publish, { slug: "what-is-panic" });
		const save = (markdown: string) =>
			t.mutation(api.admin.library.save, {
				credits: [credit],
				entry: {
					dek: "A new dek",
					primarySubject: "anxiety",
					title: "What is panic?",
				},
				facets: {},
				markdown,
				slug: "what-is-panic",
			});

		await save("Panic is a rush of fear.");
		expect((await entryRow(t, "what-is-panic")).dek).toBe("A new dek");
		await expect(save("A rewritten body.")).rejects.toThrow("safetyReviewedAt");
	});

	it("publishes a first-hand story only once consent is recorded", async () => {
		const t = asAdmin();
		await t.mutation(api.admin.sources.create, {
			slug: "xolace",
			source: source({ licence: "Xolace original", name: "Xolace" }),
		});
		await t.mutation(api.admin.library.create, {
			kind: "story",
			primarySubject: "loneliness",
			slug: "first-term",
			title: "My first term",
		});
		await t.mutation(api.admin.library.save, {
			credits: [{ pageTitle: "My first term", source: "xolace" }],
			entry: {
				dek: "A student's story",
				primarySubject: "loneliness",
				title: "My first term",
			},
			facets: {},
			markdown: "It was quiet.",
			slug: "first-term",
		});
		await expect(
			t.mutation(api.admin.library.publish, { slug: "first-term" })
		).rejects.toThrow("consentRecordedAt");

		await t.mutation(api.admin.library.recordConsent, { slug: "first-term" });
		await t.mutation(api.admin.library.publish, { slug: "first-term" });
		expect((await entryRow(t, "first-term")).active).toBe(true);

		await expect(
			t.mutation(api.admin.library.save, {
				credits: [],
				entry: {
					dek: "A student's story",
					primarySubject: "loneliness",
					title: "My first term",
				},
				facets: {},
				markdown: "It was quiet.",
				slug: "first-term",
			})
		).rejects.toThrow("needs at least 1 source");
	});
});

describe("admin/audio", () => {
	async function withTrack(extra: Partial<Doc<"audio_tracks">> = {}) {
		const t = asAdmin();
		await t.run((ctx) =>
			ctx.db.insert("audio_tracks", {
				active: false,
				durationSec: 300,
				family: "support",
				key: "support/grounding.m4a",
				sha256: "audio-sha",
				slug: "grounding",
				sourceTags: [],
				tags: ["anxiety"],
				thumbKey: "thumb/x.webp",
				thumbSha256: "thumb-sha",
				tier: 3,
				title: "Grounding",
				topic: "audio_topic_grief",
				...extra,
			})
		);
		return t;
	}

	it("can retire a live track whose stored topic is no longer catalogued", async () => {
		const t = await withTrack({
			active: true,
			safetyReviewedAt: 1,
			topic: "audio_topic_retired_topic",
		});
		await t.mutation(api.admin.audio.retire, { slug: "grounding" });
		const [row] = await t.query(api.admin.audio.list, {});
		expect(row.active).toBe(false);
	});

	it("keeps a licence's proof only while it is the same licence", async () => {
		const licence = {
			acquiredAt: 1,
			artist: "Ana",
			attributionRequired: false,
			attributionText: "Music by Ana",
			licenceName: "Pixabay",
			licenceUrl: "https://pixabay.com/service/license/",
			source: "pixabay",
			sourceUrl: "https://pixabay.com/music/1",
		};
		const t = await withTrack({
			family: "music",
			licence: { ...licence, licenceRef: "receipt-1" },
			tier: undefined,
			topic: "music_topic_sleep_rest",
		});
		const save = (l: typeof licence & { licenceRef?: string }) =>
			t.mutation(api.admin.audio.save, {
				slug: "grounding",
				track: {
					featured: false,
					licence: l,
					tags: [],
					title: "Grounding",
					topic: "music_topic_sleep_rest",
				},
			});
		await save({ ...licence, attributionText: "Music: Ana" });
		expect(
			(await t.query(api.admin.audio.list, {}))[0].licence?.licenceRef
		).toBe("receipt-1");
		await save({ ...licence, artist: "Someone else", licenceRef: "receipt-1" });
		expect(
			(await t.query(api.admin.audio.list, {}))[0].licence?.licenceRef
		).toBeUndefined();
	});

	it("keeps a tier 3 track down until it is safety-reviewed", async () => {
		const t = await withTrack();
		await expect(
			t.mutation(api.admin.audio.publish, { slug: "grounding" })
		).rejects.toThrow("needs a safety review");
		await t.mutation(api.admin.audio.markSafetyReviewed, { slug: "grounding" });
		await t.mutation(api.admin.audio.publish, { slug: "grounding" });
		await t.mutation(api.admin.audio.retire, { slug: "grounding" });
		const [row] = await t.query(api.admin.audio.list, {});
		expect(row.active).toBe(false);
		expect(row.retiredAt).toBeTypeOf("number");
	});
});

describe("admin media", () => {
	async function withSupportTrack(extra: Partial<Doc<"audio_tracks">> = {}) {
		const t = asAdmin();
		await t.run((ctx) =>
			ctx.db.insert("audio_tracks", {
				active: false,
				durationSec: 300,
				family: "support",
				key: "support/grounding/old.mp3",
				safetyReviewedAt: 1,
				sha256: OTHER_SHA,
				slug: "grounding",
				sourceTags: [],
				tags: [],
				thumbKey: "thumb/x.webp",
				thumbSha256: "x",
				tier: 2,
				title: "Grounding",
				topic: "audio_topic_grief",
				...extra,
			})
		);
		return t;
	}

	const stored = (t: Admin) =>
		t.run((ctx) => ctx.db.query("audio_tracks").first());

	it("rejects a path-traversal hash or slug in uploads", async () => {
		const t = asAdmin();
		await expect(
			t.mutation(api.admin.uploads.imageUploadUrl, {
				sha256: "../../etc",
				use: "thumb",
			})
		).rejects.toThrow("not a hex SHA-256");
		await expect(
			t.mutation(api.admin.uploads.audioUploadUrl, {
				ext: "mp3",
				family: "music",
				slug: "../rain",
			})
		).rejects.toThrow("not a valid slug");
	});

	it("creates a music draft without its licence, but won't publish it", async () => {
		const t = asAdmin();
		const create = (key: string) =>
			t.mutation(api.admin.audio.create, {
				audio: { durationSec: 118, key, sha256: SHA },
				family: "music",
				slug: "rain",
				thumb: THUMB,
				title: "Rain",
				topic: "music_topic_sleep_rest",
			});
		await expect(create("support/rain/a.mp3")).rejects.toThrow(
			"wasn't uploaded for music/rain"
		);
		await create("music/rain/a.mp3");
		expect(await stored(t)).toMatchObject({
			active: false,
			editedBy: makeIdentity().subject,
			key: "music/rain/a.mp3",
			sha256: SHA,
			thumbhash: THUMB.thumbhash,
			thumbKey: `thumb/${SHA}.webp`,
			thumbSha256: SHA,
		});
		await expect(create("music/rain/b.mp3")).rejects.toThrow("already exists");
		await expect(create("music/rain/c.m4a")).rejects.toThrow(
			"isn't an MP3 or WAV"
		);
		await expect(
			t.mutation(api.admin.audio.publish, { slug: "rain" })
		).rejects.toThrow("music needs a licence");
	});

	it("swaps in new audio, dropping the old file, the safety review and the old loudness", async () => {
		const t = await withSupportTrack({ loudness: { lufs: -14, truePeak: -1 } });
		await t.mutation(api.admin.audio.replaceAudio, {
			durationSec: 240,
			key: "support/grounding/new.mp3",
			sha256: SHA,
			slug: "grounding",
		});
		expect(await stored(t)).toMatchObject({
			durationSec: 240,
			key: "support/grounding/new.mp3",
			sha256: SHA,
		});
		expect((await stored(t))?.safetyReviewedAt).toBeUndefined();
		expect((await stored(t))?.loudness).toBeUndefined();
		expect(r2.deleteObject).toHaveBeenCalledWith(
			expect.anything(),
			"support/grounding/old.mp3"
		);
	});

	it("keeps the stored audio when the same file comes back", async () => {
		const t = await withSupportTrack();
		await t.mutation(api.admin.audio.replaceAudio, {
			durationSec: 300,
			key: "support/grounding/again.mp3",
			sha256: OTHER_SHA,
			slug: "grounding",
		});
		expect((await stored(t))?.key).toBe("support/grounding/old.mp3");
		expect(r2.deleteObject).toHaveBeenCalledWith(
			expect.anything(),
			"support/grounding/again.mp3"
		);
	});

	it("never deletes the stored audio when the same upload is sent again", async () => {
		const t = await withSupportTrack();
		await t.mutation(api.admin.audio.replaceAudio, {
			durationSec: 300,
			key: "support/grounding/old.mp3",
			sha256: OTHER_SHA,
			slug: "grounding",
		});
		expect((await stored(t))?.key).toBe("support/grounding/old.mp3");
		expect(r2.deleteObject).not.toHaveBeenCalled();
	});

	it("won't swap the audio of a live track that then needs a review", async () => {
		const t = await withSupportTrack({ active: true, tier: 3 });
		await expect(
			t.mutation(api.admin.audio.replaceAudio, {
				durationSec: 240,
				key: "support/grounding/new.mp3",
				sha256: SHA,
				slug: "grounding",
			})
		).rejects.toThrow("needs a safety review");
		expect((await stored(t))?.key).toBe("support/grounding/old.mp3");
	});

	it("discards a rejected audio upload, never the track's own file", async () => {
		const t = await withSupportTrack();
		const discard = (key: string) =>
			t.mutation(api.admin.uploads.discardAudio, { key });
		const uuid = "0f8fad5b-d9cb-469f-a165-70867728950e";
		await discard(`support/grounding/${uuid}.m4a`);
		expect(r2.deleteObject).toHaveBeenCalledWith(
			expect.anything(),
			`support/grounding/${uuid}.m4a`
		);
		vi.mocked(r2.deleteObject).mockClear();
		await t.run(async (ctx) => {
			const row = await ctx.db.query("audio_tracks").first();
			if (row) {
				await ctx.db.patch("audio_tracks", row._id, {
					key: `support/grounding/${uuid}.m4a`,
				});
			}
		});
		await discard(`support/grounding/${uuid}.m4a`);
		expect(r2.deleteObject).not.toHaveBeenCalled();
		await expect(discard(`thumb/${SHA}.webp`)).rejects.toThrow(
			"isn't an admin audio upload"
		);
		await expect(discard("support/grounding/old.mp3")).rejects.toThrow(
			"isn't an admin audio upload"
		);
	});
});
