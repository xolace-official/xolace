// A bare run with
// CONVEX_DEPLOY_KEY set refuses, because the Convex CLI would follow the key.

import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { rgbaToThumbHash } from "thumbhash";
import { catalogueFor, targetFromArgs } from "../target";

interface Source {
	refreshDays?: number;
	slug: string;
	[k: string]: unknown;
}
interface Entry {
	bodyPath: string;
	coverPath?: string;
	decorativeImages?: string[];
	reuse: string;
	slug: string;
	sources: { source: string; retrievedAt?: number }[];
	[k: string]: unknown;
}
interface Hub {
	coverPath?: string;
	slug: string;
	[k: string]: unknown;
}
interface Audio {
	active: boolean;
	audioPath: string;
	entrySlug: string;
	title?: string;
	transcriptPath: string;
}

const args = process.argv.slice(2);
const i = args.indexOf("--manifest");
const coverVariants = args.includes("--cover-variants");
const dryRun = args.includes("--dry-run");
const target = targetFromArgs(args);
const manifestPath = path.resolve(
	i === -1 ? `scripts/library/${catalogueFor(args)}/manifest.json` : args[i + 1]
);
const dir = path.dirname(manifestPath);
const DAY_MS = 86_400_000;
const PREVIEW_SEC = 30;

const readJson = <T>(p: string): T => JSON.parse(readFileSync(p, "utf8"));
const sha256 = (...parts: string[]) =>
	createHash("sha256").update(parts.join("\u0000")).digest("hex");

function convexRun<T = { action: string }>(fn: string, jsonArgs: unknown): T {
	const out = execFileSync(
		"npx",
		["convex", "run", fn, JSON.stringify(jsonArgs), ...target.convexArgs],
		{ encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }
	);
	// A `null` return (imageSources:note) prints nothing.
	return (out.trim() ? JSON.parse(out) : null) as T;
}

let failures = 0;
async function attempt(
	label: string,
	fn: () => { action: string } | Promise<{ action: string }>
) {
	try {
		console.log(`${label}: ${(await fn()).action}`);
	} catch (err) {
		failures += 1;
		console.error(`${label}: FAILED — ${(err as Error).message}`);
	}
}

async function upload(key: string, body: Buffer) {
	const { url } = convexRun<{ url: string }>(
		"ai/paths/audioTracks:mintUploadUrl",
		{ key }
	);
	const res = await fetch(url, {
		body: new Uint8Array(body),
		method: "PUT",
		signal: AbortSignal.timeout(10 * 60_000),
	});
	if (!res.ok) {
		throw new Error(`upload failed (${res.status}): ${key}`);
	}
}

async function uploadContent(prefix: string, file: Buffer, ext: string) {
	const key = `${prefix}/${createHash("sha256").update(file).digest("hex")}${ext}`;
	await upload(key, file);
	return key;
}

const readCover = (coverPath: string) =>
	readFileSync(path.resolve(dir, "media/cover", coverPath));

async function uploadCover(
	coverPath: string,
	prefix = "library-thumb",
	file = readCover(coverPath)
) {
	return {
		coverKey: await uploadContent(
			prefix,
			file,
			path.extname(coverPath).toLowerCase()
		),
	};
}

async function coverFields(
	coverPath: string | undefined,
	prefix: string,
	variants: (file: Buffer) => Promise<object>
) {
	if (!coverPath) {
		return {};
	}
	const file = readCover(coverPath);
	return {
		...(await uploadCover(coverPath, prefix, file)),
		...(coverVariants ? await variants(file) : {}),
	};
}

async function uploadCoverVariant(file: Buffer, px: number, prefix: string) {
	const webp = await sharp(file)
		.resize(px, px, {
			fit: "inside",
			kernel: "lanczos3",
			withoutEnlargement: true,
		})
		.webp({ effort: 6, quality: 78 })
		.toBuffer();
	const key = await uploadContent(prefix, webp, ".webp");
	try {
		convexRun("imports/imageSources:note", {
			pairs: [
				{
					sourceSha256: createHash("sha256").update(file).digest("hex"),
					webpSha256: createHash("sha256").update(webp).digest("hex"),
				},
			],
		});
	} catch (err) {
		console.warn(`  image source not noted: ${(err as Error).message}`);
	}
	console.log(
		`  ${px}px ${key}: ${webp.length} bytes (original ${file.length} bytes)`
	);
	return key;
}

async function uploadCoverVariants(file: Buffer) {
	return {
		cover512Key: await uploadCoverVariant(file, 512, "library-thumb"),
		cover1280Key: await uploadCoverVariant(file, 1280, "library-thumb"),
		coverThumbhash: await thumbhashOf(file),
	};
}

async function uploadHubCoverVariants(file: Buffer) {
	return {
		cover1280Key: await uploadCoverVariant(file, 1280, "hub-cover"),
		coverThumbhash: await thumbhashOf(file),
	};
}

// ThumbHash encodes at most 100×100 RGBA.
async function thumbhashOf(file: Buffer) {
	const { data, info } = await sharp(file)
		.resize(100, 100, { fit: "inside" })
		.ensureAlpha()
		.raw()
		.toBuffer({ resolveWithObject: true });
	return Buffer.from(rgbaToThumbHash(info.width, info.height, data)).toString(
		"base64"
	);
}

async function ingestAudio(a: Audio) {
	const media = path.join(dir, "media");
	const file = path.resolve(media, a.audioPath);
	const audio = readFileSync(file);
	const transcript = readFileSync(
		path.resolve(media, a.transcriptPath),
		"utf8"
	).trim();
	const ext = path.extname(file);
	const durationSec = Number(
		execFileSync(
			"ffprobe",
			[
				"-v",
				"error",
				"-show_entries",
				"format=duration",
				"-of",
				"csv=p=0",
				file,
			],
			{ encoding: "utf8" }
		)
	);
	if (!(durationSec > PREVIEW_SEC)) {
		throw new Error(
			`audio is ${durationSec}s — must be longer than the ${PREVIEW_SEC}s preview`
		);
	}
	const previewFile = path.join(
		mkdtempSync(path.join(tmpdir(), "library-audio-")),
		`preview${ext}`
	);
	execFileSync("ffmpeg", [
		"-v",
		"error",
		"-i",
		file,
		"-t",
		String(PREVIEW_SEC),
		"-c",
		"copy",
		previewFile,
	]);

	const id = randomUUID();
	const key = `library/${a.entrySlug}/${id}${ext}`;
	const previewKey = `library/${a.entrySlug}/${id}.preview${ext}`;
	try {
		await upload(key, audio);
		await upload(previewKey, readFileSync(previewFile));
	} catch (err) {
		for (const k of [key, previewKey]) {
			try {
				convexRun("ai/paths/audioTracks:discardUpload", { audioKey: k });
			} catch {
				// best-effort: an orphan blob is harmless
			}
		}
		throw err;
	}
	// No discard past this point: a failed CLI call may still have committed,
	// and the row would then point at deleted blobs. Worst case is an orphan.
	return convexRun("library/audio:upsertEntryAudio", {
		audio: {
			active: a.active,
			durationSec: Math.round(durationSec),
			entrySlug: a.entrySlug,
			key,
			previewKey,
			sha256: sha256(
				createHash("sha256").update(audio).digest("hex"),
				transcript
			),
			title: a.title,
			transcript,
		},
	});
}

async function main() {
	const sources = readJson<Source[]>(path.join(dir, "sources.json"));
	const entries = readJson<Entry[]>(manifestPath);
	const hubs = readJson<Hub[]>(path.join(dir, "hubs.json"));

	const audioPath = path.join(dir, "audio.json");
	const audio = existsSync(audioPath) ? readJson<Audio[]>(audioPath) : [];
	if (dryRun) {
		const missing = [
			...new Set([
				...entries.map((e) => e.bodyPath),
				...[...entries, ...hubs].flatMap((e) =>
					e.coverPath ? [path.join("media/cover", e.coverPath)] : []
				),
				...audio.flatMap((a) =>
					[a.audioPath, a.transcriptPath].map((p) => path.join("media", p))
				),
			]),
		].filter((file) => !existsSync(path.resolve(dir, file)));
		console.log(
			[
				`Target: ${target.label}`,
				`Manifest: ${manifestPath}`,
				`Would ingest ${sources.length} source(s), ${entries.length} entr(ies), ${hubs.length} hub(s), ${audio.length} narration(s)`,
				missing.length > 0
					? `Missing files (${missing.length}): ${missing.join(", ")}`
					: "All files present",
			].join("\n")
		);
		return;
	}
	console.log(`Ingesting into ${target.label}`);
	if (target.pushFunctions) {
		execFileSync("npx", ["convex", "dev", "--once"], { stdio: "inherit" });
	}

	for (const source of sources) {
		await attempt(`source ${source.slug}`, () =>
			convexRun("library/ingest:upsertSource", {
				sha256: sha256(JSON.stringify(source)),
				source,
			})
		);
	}

	const refreshDays = new Map(sources.map((s) => [s.slug, s.refreshDays]));
	for (const record of entries) {
		const [s] = record.sources;
		const days = s && refreshDays.get(s.source);
		if (
			days &&
			record.reuse === "verbatim" &&
			(s.retrievedAt ?? 0) < Date.now() - days * DAY_MS
		) {
			console.warn(
				`entry ${record.slug}: WARNING — verbatim copy older than ${days} days, re-pull it from ${s.source}`
			);
		}
		await attempt(`entry ${record.slug}`, async () => {
			const markdown = readFileSync(path.resolve(dir, record.bodyPath), "utf8");
			const {
				bodyPath: _bodyPath,
				coverPath,
				decorativeImages,
				...rest
			} = record;
			const cover = await coverFields(
				coverPath,
				"library-thumb",
				uploadCoverVariants
			);
			const entry = { ...rest, ...cover };
			return convexRun("library/ingest:upsertEntry", {
				decorativeImages,
				entry,
				markdown,
				sha256: sha256(JSON.stringify({ ...record, ...cover }), markdown),
			});
		});
	}

	for (const hub of hubs) {
		await attempt(`hub ${hub.slug}`, async () => {
			const { coverPath, ...rest } = hub;
			const cover = await coverFields(
				coverPath,
				"hub-cover",
				uploadHubCoverVariants
			);
			const doc = { ...rest, ...cover };
			return convexRun("library/ingest:upsertHub", {
				hub: doc,
				sha256: sha256(JSON.stringify(doc)),
			});
		});
	}

	for (const a of audio) {
		await attempt(`audio ${a.entrySlug}`, () => ingestAudio(a));
	}

	if (failures > 0) {
		process.exit(1);
	}
}

main();
