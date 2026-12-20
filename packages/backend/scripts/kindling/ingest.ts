// A bare run with
// CONVEX_DEPLOY_KEY set refuses, because the Convex CLI would follow the key.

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
	bestAt?: ("dawn" | "day" | "evening" | "late")[];
	durationSec: number;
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
	transcript?: string;
};
type MusicTrack = SharedFields & {
	family: "music";
	licence: Record<string, unknown>;
	secondaryTopic?: string;
	sound?: Record<string, unknown>;
	whatItsFor?: string;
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
const UPLOAD_TIMEOUT_MS = 10 * 60_000;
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

const thumbs = new Map<string, Promise<Thumb>>();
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

	const thumbKeyCounts = new Map<string, number>();
	for (const entry of [...manifest, ...topics]) {
		let key: string;
		try {
			({ key } = await thumbOf(entry.thumbPath));
		} catch {
			continue;
		}
		thumbKeyCounts.set(key, (thumbKeyCounts.get(key) ?? 0) + 1);
	}
	const sharedThumbKeys = new Set(
		[...thumbKeyCounts].filter(([, count]) => count > 1).map(([key]) => key)
	);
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
