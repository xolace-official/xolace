// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { r2 } from "../ai/paths/audioTracks";
import { type asAdmin, asUnauthed } from "../test/harness.helpers";
import { makeWav } from "./fixtures.helpers";
import { PEAK_BARS } from "./peaks";

vi.mock("../lib/aggregates", async () =>
	(await import("../test/mocks.helpers")).aggregatesMock()
);

const OTHER_SHA = "b".repeat(64);
const MEASURE = "audio/measurePeaks:measure";

const STEP_WAV = makeWav(
	Array.from({ length: 9600 }, (_, i) => [
		(i < 4800 ? 0.8 : 0.4) * (i % 2 ? 1 : -1),
	]),
	{ bits: 16 }
);
const STEP_PEAKS = [...new Array(30).fill(1), ...new Array(30).fill(0.5)];
const STEP_SEC = 1;
const FLAT_PEAKS = new Array(PEAK_BARS).fill(0.5);

let files: Map<string, Uint8Array<ArrayBuffer>>;
let failing: Map<string, number>;
const fetchSpy = vi.fn((url: string | URL | Request) => {
	const key = String(url).replace("https://r2.test/", "");
	const status = failing.get(key);
	if (status) {
		return Promise.resolve(new Response("<Error/>", { status }));
	}
	const body = files.get(key);
	return Promise.resolve(
		body
			? new Response(body)
			: new Response("<Error>NoSuchKey</Error>", { status: 404 })
	);
});

beforeEach(() => {
	vi.useFakeTimers();
	files = new Map();
	failing = new Map();
	vi.stubGlobal("fetch", fetchSpy);
	vi.spyOn(r2, "getUrl").mockImplementation(
		async (key) => `https://r2.test/${key}`
	);
	vi.spyOn(r2, "deleteObject").mockResolvedValue(undefined);
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	fetchSpy.mockClear();
});

type Root = Pick<ReturnType<typeof asAdmin>, "action" | "mutation" | "run">;

function insertTrack(
	t: Root,
	extra: Partial<Doc<"audio_tracks">> = {}
): Promise<Id<"audio_tracks">> {
	return t.run((ctx) =>
		ctx.db.insert("audio_tracks", {
			active: true,
			durationSec: STEP_SEC,
			family: "support",
			key: "support/grounding/old.wav",
			sha256: OTHER_SHA,
			slug: "grounding",
			sourceTags: [],
			tags: [],
			thumbKey: "thumb/x.webp",
			thumbSha256: "x",
			title: "Grounding",
			topic: "audio_topic_grief",
			...extra,
		})
	);
}

const track = (t: Root, id: Id<"audio_tracks">) =>
	t.run((ctx) => ctx.db.get("audio_tracks", id));

interface MeasureArgs {
	retry?: boolean;
	trackId: Id<"audio_tracks">;
}

async function scheduledMeasureArgs(t: Root) {
	const jobs = await t.run((ctx) =>
		ctx.db.system.query("_scheduled_functions").collect()
	);
	// convex-test names it "audio/measurePeaks:measure"; a deployment adds ".js".
	return jobs
		.filter((j) => j.name.replace(".js:", ":") === MEASURE)
		.map((j) => j.args[0] as MeasureArgs);
}

const scheduledMeasures = async (t: Root) =>
	(await scheduledMeasureArgs(t)).map((a) => a.trackId);

const measure = (t: Root, trackId: Id<"audio_tracks">, retry?: boolean) =>
	t.action(internal.audio.measurePeaks.measure, { retry, trackId });

const JUNK = new TextEncoder().encode("<html>Service unavailable</html>");

describe("migrations:backfillTrackPeaks", () => {
	const runBackfill = (t: Root) =>
		t.mutation(internal.migrations.backfillTrackPeaks, {
			batchSize: 100,
			cursor: null,
			dryRun: false,
			oneBatchOnly: true,
		});

	it("measures every support track still missing peaks, and skips the rest", async () => {
		vi.spyOn(console, "warn").mockImplementation(() => undefined);
		const t = asUnauthed();
		const live = await insertTrack(t, { key: "support/a/1.wav", slug: "a" });
		const draft = await insertTrack(t, {
			active: false,
			key: "support/b/1.wav",
			slug: "b",
		});
		const broken = await insertTrack(t, { key: "support/c/1.wav", slug: "c" });
		const done = await insertTrack(t, { peaks: FLAT_PEAKS, slug: "d" });
		const music = await insertTrack(t, {
			family: "music",
			key: "music/e/1.wav",
			slug: "e",
			topic: "music_topic_sleep_rest",
		});
		files.set("support/a/1.wav", STEP_WAV);
		files.set("support/b/1.wav", STEP_WAV);
		files.set("support/c/1.wav", JUNK);

		await runBackfill(t);
		const scheduled = await scheduledMeasures(t);
		expect(scheduled.sort()).toEqual([live, draft, broken].sort());

		for (const id of scheduled) {
			await measure(t, id);
		}
		expect((await track(t, live))?.peaks).toEqual(STEP_PEAKS);
		expect((await track(t, draft))?.peaks).toEqual(STEP_PEAKS);
		expect((await track(t, broken))?.peaks).toBeUndefined();
		expect((await track(t, done))?.peaks).toEqual(FLAT_PEAKS);
		expect((await track(t, music))?.peaks).toBeUndefined();

		await runBackfill(t);
		expect((await scheduledMeasures(t)).slice(scheduled.length)).toEqual([
			broken,
		]);
	});
});
