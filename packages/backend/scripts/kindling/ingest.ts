// Kindling catalogue ingestion (#328, docs/paths-v1.md §3.4).
//
// Uploads local audio + thumbnail files to R2 and upserts their rows into
// `audio_tracks`. Idempotent — safe to re-run the whole manifest.
//
// Topic art (#354): `topics.json` beside the manifest holds
// `[{ slug, title?, thumbPath }]` and is ingested as a first pass into
// `topics` via `upsertTopic`. Covers go through the same WebP pipeline as
// track thumbs (below) and share the content-addressed `thumb/<sha>.webp`
// key space. A cover whose key already backs the slug's
// row is not re-uploaded, so a title-only edit is cheap; an unknown slug is
// rejected by the mutation and leaves no row or blob behind.
//
// Dev fixtures (scripts/kindling/dev/) and the real curated catalogue
// (scripts/kindling/prod/, ~400 tracks) are separate manifest+topics+media
// trees — never one set uploaded to two deployments. `--prod` targets the
// prod Convex deployment/bucket AND defaults manifest/media to the prod/
// tree, so a bare `--prod` can't accidentally push the tiny dev fixture set
// as if it were the real catalogue. `--deploy-key` (staging, a preview) is
// for testing, so it defaults to the dev/ tree. Pass `--manifest`/`--media`
// explicitly to override either side independently.
//
// Which deployment (../target.ts): a bare run reaches only your own dev
// deployment (.env.local) and first pushes this checkout's functions to it.
// `--prod` and `--deploy-key` (needs CONVEX_DEPLOY_KEY, e.g. staging's) are
// the release owner's; agents never pass them. A bare run with
// CONVEX_DEPLOY_KEY set refuses, because the Convex CLI would follow the key.
//
// Where it lands: audio and WebP thumbs go to Cloudflare R2 through the
// deployment's R2 component, rows to `audio_tracks` / `topics`, and each new
// or changed track is embedded into the meaning index. So the target
// deployment needs R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_ENDPOINT,
// R2_BUCKET and OPENAI_API_KEY set, and a deploy key that may run internal
// functions.
//
// Usage:
//   bun scripts/kindling/ingest.ts --update-hashes   # fill in audio sha256 fields from local files
//   bun scripts/kindling/ingest.ts --update-hashes --prod (or --manifest scripts/kindling/prod/manifest.json explicitly)
//   bun scripts/kindling/ingest.ts                    # dev deployment + dev/ fixtures
//   bun scripts/kindling/ingest.ts --prod             # prod deployment + prod/ curated catalogue
//   bun scripts/kindling/ingest.ts --deploy-key       # CONVEX_DEPLOY_KEY's deployment (staging) + dev/ fixtures
//   bun scripts/kindling/ingest.ts --dry-run [--deploy-key]   # print target, trees and missing media; no Convex calls
//   bun scripts/kindling/ingest.ts --manifest scripts/kindling/dev/manifest.json   # topics.json is read from the same dir
//
//   bun scripts/kindling/ingest.ts --thumbs-only [--prod | --deploy-key]   # re-upload thumbs only, no audio
//   bun scripts/kindling/ingest.ts --prod --only a,b,c        # just these track slugs, no topics
//   bun scripts/kindling/ingest.ts --prod --concurrency 2     # fewer uploads at once (default 5)
//
// Uploads retry a dropped connection or a 429/5xx with backoff. A run that
// still has failures prints an `--only` list of just those tracks to rerun.
//
// Thumbnails are never uploaded as-is: each source is resized to a 1080px
// WebP (sharp: lanczos3, q78, effort 6 — the library cover settings) and
// keyed by the WebP's hash; that hash is the row's `thumbSha256` (manifests
// carry no thumb hash — a stale one in old JSON is overwritten). A base64
// ThumbHash of it is stored on the row for the blurred placeholder.
// The first full run after switching to WebP reports unchanged-audio tracks
// as "updated" (stored source hash ≠ WebP hash); so does a sharp/libvips
// upgrade that changes the encoder's output. 1080 covers the widest use (the hub hero);
// 4375² sources made every Browse row decode ~19MP. `--thumbs-only` swaps
// thumbs on existing rows without the audio re-upload a full run does.
//
// Drives Convex via the local `convex` CLI (reuses your existing CLI login — no new secret).

import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
	createReadStream,
	existsSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { rgbaToThumbHash } from "thumbhash";
import { catalogueFor, type Target, targetFromArgs } from "../target";

interface SharedFields {
	audioPath: string;
	// Explore's "For the hour" (B6): the times of day it suits. Leave out to keep what's stored.
	bestAt?: ("dawn" | "day" | "evening" | "late")[];
	durationSec: number;
	// measure-loudness.ts; sent only while it was measured on this audio
	loudness?: { lufs: number; sha256: string; truePeak: number };
	newUntil?: number;
	sha256: string;
	slug: string;
	tags: string[];
	thumbPath: string;
	title: string;
	topic: string;
}
type SupportTrack = SharedFields & {
	family: "support";
	narrators?: string[];
	series?: string;
	seriesTitle?: string;
	episodeNumber?: number;
	tier?: number;
	safetyReviewedAt?: number;
	transcript?: string; // the meaning index embeds it (#572)
};
type MusicTrack = SharedFields & {
	family: "music";
	licence: Record<string, unknown>;
	secondaryTopic?: string; // another music_topic_* it also lists under in Browse
	sound?: Record<string, unknown>; // what a listening review heard (describe-music.ts)
	whatItsFor?: string; // one line, embedded with title + tags (#572)
};
type ManifestTrack = SupportTrack | MusicTrack;
interface ManifestTopic {
	slug: string;
	thumbPath: string;
	title?: string;
}

const args = process.argv.slice(2);
const flag = (name: string, fallback: string) => {
	const i = args.indexOf(`--${name}`);
	return i === -1 ? fallback : args[i + 1];
};
const updateHashes = args.includes("--update-hashes");
const thumbsOnly = args.includes("--thumbs-only");
const dryRun = args.includes("--dry-run");
const THUMB_PX = 1080;
const catalogueDir = catalogueFor(args);
const manifestPath = path.resolve(
	flag("manifest", `scripts/kindling/${catalogueDir}/manifest.json`)
);
const topicsPath = path.join(path.dirname(manifestPath), "topics.json");
const mediaDir = path.resolve(
	flag("media", `scripts/kindling/${catalogueDir}/media`)
);
const only = args.includes("--only")
	? new Set(
			flag("only", "")
				.split(",")
				.map((slug) => slug.trim())
				.filter(Boolean)
		)
	: undefined;
const CONCURRENCY = Number(flag("concurrency", "5"));
if (!Number.isInteger(CONCURRENCY) || CONCURRENCY < 1) {
	throw new Error("--concurrency must be a positive whole number");
}
const UPLOAD_TIMEOUT_MS = 10 * 60_000; // audio files can be tens of MB
const UPLOAD_ATTEMPTS = 4;
const RETRY_BASE_MS = 2000;
const TOO_MANY_REQUESTS = 429;
const SERVER_ERROR = 500;

function sha256File(filePath: string): Promise<string> {
	return new Promise((resolve, reject) => {
		const hash = createHash("sha256");
		createReadStream(filePath)
			.on("data", (chunk) => hash.update(chunk))
			.on("error", reject)
			.on("end", () => resolve(hash.digest("hex")));
	});
}

// Resolved on first use: `--update-hashes` reads local files only, so it
// needs no deployment.
let target: Target | undefined;
const deployment = () => {
	target ??= targetFromArgs(args);
	return target;
};

interface Upload {
	key: string;
	url: string;
}

/** `T` is what the function returns; `convex run` prints it as JSON. */
function convexRun<T = unknown>(fn: string, jsonArgs: unknown): T {
	const out = execFileSync(
		"npx",
		["convex", "run", fn, JSON.stringify(jsonArgs), ...deployment().convexArgs],
		{ encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }
	);
	// A `null` return prints nothing.
	return (out.trim() ? JSON.parse(out) : null) as T;
}

function ext(filePath: string): string {
	return path.extname(filePath).slice(1);
}

interface Thumb {
	file: Buffer;
	key: string;
	sha256: string;
	thumbhash: string;
}

// Resized WebP + ThumbHash of a source thumb, memoised by path: shared art
// is processed once and every entry using it gets the same key.
const thumbs = new Map<string, Promise<Thumb>>();
// Which source made each WebP, noted in one call after every thumb is made.
const sourcePairs: { sourceSha256: string; webpSha256: string }[] = [];
function thumbOf(thumbPath: string): Promise<Thumb> {
	let thumb = thumbs.get(thumbPath);
	if (!thumb) {
		thumb = (async () => {
			const source = readFileSync(path.resolve(mediaDir, thumbPath));
			const file = await sharp(source)
				.resize(THUMB_PX, THUMB_PX, {
					fit: "inside",
					kernel: "lanczos3",
					withoutEnlargement: true,
				})
				.webp({ effort: 6, quality: 78 })
				.toBuffer();
			// ThumbHash encodes at most 100×100 RGBA.
			const { data, info } = await sharp(file)
				.resize(100, 100, { fit: "inside" })
				.ensureAlpha()
				.raw()
				.toBuffer({ resolveWithObject: true });
			const sha256 = createHash("sha256").update(file).digest("hex");
			// So an admin import of this same source keeps this WebP rather than
			// re-encoding it (convex/imports/imageSources.ts). Sent once, in main.
			sourcePairs.push({
				sourceSha256: createHash("sha256").update(source).digest("hex"),
				webpSha256: sha256,
			});
			const thumbhash = Buffer.from(
				rgbaToThumbHash(info.width, info.height, data)
			).toString("base64");
			return { file, key: `thumb/${sha256}.webp`, sha256, thumbhash };
		})();
		thumbs.set(thumbPath, thumb);
	}
	return thumb;
}

// Retries what a busy link or R2 throttling causes: a dropped connection
// (fetch rejects) and 429/5xx. The presigned URL is reused, so a retry PUTs
// to the same key.
async function putFile(url: string, filePath: string | Buffer): Promise<void> {
	const body = new Uint8Array(
		typeof filePath === "string" ? readFileSync(filePath) : filePath
	);
	for (let attempt = 1; ; attempt++) {
		let res: Response | undefined;
		let dropped: Error | undefined;
		try {
			res = await fetch(url, {
				body,
				method: "PUT",
				signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
			});
		} catch (err) {
			dropped = err as Error;
		}
		if (res?.ok) {
			return;
		}
		const error =
			dropped ??
			new Error(
				`upload failed (${res?.status})${typeof filePath === "string" ? `: ${filePath}` : ""}`
			);
		const retryable =
			!res || res.status === TOO_MANY_REQUESTS || res.status >= SERVER_ERROR;
		if (!retryable || attempt === UPLOAD_ATTEMPTS) {
			throw error;
		}
		await new Promise((resolve) =>
			setTimeout(resolve, RETRY_BASE_MS * 2 ** (attempt - 1))
		);
	}
}

async function ingestOne(
	track: ManifestTrack,
	sharedThumbKeys: Set<string>
): Promise<void> {
	if (
		track.family === "support" &&
		(track.tier ?? 0) >= 3 &&
		!track.safetyReviewedAt
	) {
		throw new Error(`tier ${track.tier} requires safetyReviewedAt`);
	}

	// Thumb before audio (docs/paths-v1.md §3.4 step 2): if the run dies
	// mid-track, a row is never created pointing at a missing thumbnail.
	const thumb = await thumbOf(track.thumbPath);
	const thumbKey = thumb.key;
	const audioKey = `${track.family}/${track.slug}/${randomUUID()}.${ext(track.audioPath)}`;
	try {
		const thumbUpload = convexRun<Upload>(
			"ai/paths/audioTracks:mintUploadUrl",
			{
				key: thumbKey,
			}
		);
		await putFile(thumbUpload.url, thumb.file);

		if (thumbsOnly) {
			convexRun("ai/paths/audioTracks:setTrackThumb", {
				slug: track.slug,
				thumbhash: thumb.thumbhash,
				thumbKey,
				thumbSha256: thumb.sha256,
			});
			console.log(
				`${track.slug}: thumb ${thumbKey} (${thumb.file.length} bytes)`
			);
			return;
		}

		const audioUpload = convexRun<Upload>(
			"ai/paths/audioTracks:mintUploadUrl",
			{
				key: audioKey,
			}
		);
		await putFile(audioUpload.url, path.resolve(mediaDir, track.audioPath));

		const {
			audioPath: _audioPath,
			loudness,
			thumbPath: _thumbPath,
			...rest
		} = track;
		const result = convexRun<{ action: string }>(
			"ai/paths/audioTracks:upsertTrack",
			{
				track: {
					...rest,
					key: audioUpload.key,
					...(loudness?.sha256 === track.sha256 && {
						loudness: { lufs: loudness.lufs, truePeak: loudness.truePeak },
					}),
					thumbhash: thumb.thumbhash,
					thumbKey: thumbUpload.key,
					thumbSha256: thumb.sha256,
				},
			}
		);
		console.log(`${track.slug}: ${result.action}`);
	} catch (err) {
		// Blobs from this attempt are orphans; deleting a key that was never
		// uploaded is a no-op. A thumbKey shared with another manifest entry is
		// left alone — a concurrent worker may be mid-upload to it and not yet
		// have a row referencing it, so deleting here would race it (#354);
		// an unreferenced shared blob is a harmless orphan for GC, not a bug.
		try {
			convexRun("ai/paths/audioTracks:discardUpload", {
				audioKey: thumbsOnly ? undefined : audioKey,
				thumbKey: sharedThumbKeys.has(thumbKey) ? undefined : thumbKey,
			});
		} catch (cleanupErr) {
			console.error(
				`${track.slug}: cleanup failed — ${(cleanupErr as Error).message}`
			);
		}
		throw err;
	}
}

async function ingestTopic(
	topic: ManifestTopic,
	liveThumbKeys: Record<string, string>,
	sharedThumbKeys: Set<string>
): Promise<void> {
	const thumb = await thumbOf(topic.thumbPath);
	const thumbKey = thumb.key;
	const uploaded = liveThumbKeys[topic.slug] !== thumbKey;
	try {
		if (uploaded) {
			const upload = convexRun<Upload>("ai/paths/audioTracks:mintUploadUrl", {
				key: thumbKey,
			});
			await putFile(upload.url, thumb.file);
		}
		const { thumbPath: _thumbPath, ...rest } = topic;
		const result = convexRun<{ action: string }>(
			"ai/paths/audioTracks:upsertTopic",
			{
				topic: {
					...rest,
					thumbhash: thumb.thumbhash,
					thumbKey,
					thumbSha256: thumb.sha256,
				},
			}
		);
		console.log(`topic ${topic.slug}: ${result.action}`);
	} catch (err) {
		if (!uploaded) {
			throw err;
		}
		// See the matching comment in ingestOne — don't race a concurrent
		// worker uploading to the same content-addressed key.
		if (!sharedThumbKeys.has(thumbKey)) {
			try {
				convexRun("ai/paths/audioTracks:discardUpload", { thumbKey });
			} catch (cleanupErr) {
				console.error(
					`topic ${topic.slug}: cleanup failed — ${(cleanupErr as Error).message}`
				);
			}
		}
		throw err;
	}
}

async function pool<T>(
	items: T[],
	limit: number,
	worker: (item: T) => Promise<void>
): Promise<void> {
	const queue = [...items];
	await Promise.all(
		Array.from({ length: limit }, async () => {
			for (let item = queue.shift(); item; item = queue.shift()) {
				await worker(item);
			}
		})
	);
}

async function main() {
	const manifest: ManifestTrack[] = JSON.parse(
		readFileSync(manifestPath, "utf8")
	);
	const topics: ManifestTopic[] = JSON.parse(readFileSync(topicsPath, "utf8"));

	// `--only` reruns named tracks (usually a failed run's list); topics are
	// left alone.
	const tracks = only
		? manifest.filter((track) => only.has(track.slug))
		: manifest;
	const unknown = [...(only ?? [])].filter(
		(slug) => !manifest.some((track) => track.slug === slug)
	);
	if (unknown.length > 0) {
		throw new Error(`--only: not in the manifest: ${unknown.join(", ")}`);
	}

	if (updateHashes) {
		for (const track of manifest) {
			track.sha256 = await sha256File(path.resolve(mediaDir, track.audioPath));
		}
		writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
		console.log(`Updated hashes for ${manifest.length} tracks`);
		return;
	}

	const { label, pushFunctions } = deployment();
	if (dryRun) {
		const missing = [
			...new Set([
				...manifest.flatMap((track) => [track.thumbPath, track.audioPath]),
				...topics.map((topic) => topic.thumbPath),
			]),
		].filter((file) => !existsSync(path.resolve(mediaDir, file)));
		console.log(
			[
				`Target: ${label}`,
				`Manifest: ${manifestPath}`,
				`Media: ${mediaDir}`,
				`Would ingest ${only ? 0 : topics.length} topic(s) and ${tracks.length} track(s)${thumbsOnly ? " (thumbs only)" : ""}`,
				missing.length > 0
					? `Missing media (${missing.length}): ${missing.join(", ")}`
					: "All media present",
			].join("\n")
		);
		return;
	}
	console.log(`Ingesting into ${label}`);
	if (pushFunctions) {
		execFileSync("npx", ["convex", "dev", "--once"], { stdio: "inherit" });
	}

	// A thumbKey used by >1 manifest/topic entry may have concurrent workers
	// uploading to it at once; cleanup must never delete those (#354 race).
	const thumbKeyCounts = new Map<string, number>();
	for (const entry of [...manifest, ...topics]) {
		let key: string;
		try {
			({ key } = await thumbOf(entry.thumbPath));
		} catch {
			// Missing/unreadable thumb: the memoised rejection fails just this
			// entry in ingestOne/ingestTopic, before anything is uploaded.
			continue;
		}
		thumbKeyCounts.set(key, (thumbKeyCounts.get(key) ?? 0) + 1);
	}
	const sharedThumbKeys = new Set(
		[...thumbKeyCounts].filter(([, count]) => count > 1).map(([key]) => key)
	);
	// Only spares a later admin import a re-encode, so a failure warns and the
	// ingest goes on.
	if (sourcePairs.length > 0) {
		try {
			convexRun("imports/imageSources:note", { pairs: sourcePairs });
		} catch (err) {
			console.warn(`Image sources not noted: ${(err as Error).message}`);
		}
	}

	let failures = 0;
	const liveThumbKeys = convexRun<Record<string, string>>(
		"ai/paths/audioTracks:listTopicThumbKeys",
		{}
	);
	const failedSlugs: string[] = [];
	await pool(only ? [] : topics, CONCURRENCY, async (topic) => {
		try {
			await ingestTopic(topic, liveThumbKeys, sharedThumbKeys);
		} catch (err) {
			failures += 1;
			console.error(`topic ${topic.slug}: FAILED — ${(err as Error).message}`);
		}
	});
	await pool(tracks, CONCURRENCY, async (track) => {
		try {
			await ingestOne(track, sharedThumbKeys);
		} catch (err) {
			failures += 1;
			failedSlugs.push(track.slug);
			console.error(`${track.slug}: FAILED — ${(err as Error).message}`);
		}
	});
	if (failedSlugs.length > 0) {
		console.error(
			`\n${failedSlugs.length} track(s) failed. Rerun just those with:\n  --only ${failedSlugs.join(",")}`
		);
	}
	if (failures > 0) {
		process.exit(1);
	}
}

main();
