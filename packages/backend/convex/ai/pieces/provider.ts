/**
 * Who makes a piece's music (#997): ElevenLabs (a plan fitted to the length
 * paid for, then detailed compose from it), or, on a
 * dev or e2e deployment that switches it on, a fake that returns a fixture
 * MP3 so E2E never spends ElevenLabs money. One function, `composePiece`;
 * the caller can't tell which answered.
 */
import { fakeCompose } from "../../pieces/fakeMusic";
import {
	composeBody,
	PIECE_MODEL_ID,
	type PieceAsk,
	planBody,
} from "../../pieces/prompt";
import { PieceRefused, refusalOf } from "../../pieces/refusal";
import type { SongMetadata, WordTimestamp } from "../../pieces/validators";

const BOUNDARY_PARAM = /boundary="?([^";]+)"?/i;
const LINE_BREAK = /\r?\n/;
const LEADING_DASHES = /^--/;
const BLANK_LINE = /\r?\n\r?\n/;

/** ElevenLabs' default for v2 models, named so a stored MP3's format is known. */
const OUTPUT_FORMAT = "mp3_48000_192";
const BITS_PER_KBIT = 1000;
const OUTPUT_KBPS = 192;
const MS_PER_S = 1000;
const BITS_PER_BYTE = 8;
/**
 * Layer III bitrates in kbps, by the 4-bit index in a frame's header: MPEG-1
 * (32, 44.1 and 48 kHz), then MPEG-2 and 2.5 (the lower rates). 0 is an
 * index that names none.
 */
const MPEG1_KBPS = [
	0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0,
];
const MPEG2_KBPS = [
	0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0,
];
/**
 * A frame's header: 11 sync bits, then in its second byte the MPEG version
 * (bits 3–4) and the layer (bits 1–2), and in the high half of its third the
 * bitrate's index.
 */
const FRAME_SYNC = 0xff;
const FRAME_SYNC_REST = 0xe0;
const VERSION_SHIFT = 3;
const LAYER_SHIFT = 1;
const TWO_BITS = 0b11;
const MPEG1 = 0b11;
const LAYER3 = 0b01;
const BITRATE_SHIFT = 4;
/** An ID3v2 tag: "ID3", a 10-byte header, its size in four 7-bit bytes. */
const ID3_MAGIC = [0x49, 0x44, 0x33];
const ID3_HEADER_BYTES = 10;
const ID3_SIZE_AT = 6;
const ID3_SIZE_BYTES = 4;
const ID3_BITS_PER_SIZE_BYTE = 7;
const ID3_FLAGS_AT = 5;
const ID3_HAS_FOOTER = 0x10;
/**
 * C2PA signing (#997): off until a real piece shows it is free and plays as
 * usual. Not measured yet (no ElevenLabs key on a dev deployment); the PR
 * says so.
 */
const SIGN_WITH_C2PA = false;
const API = "https://api.elevenlabs.io/v1/music";
/** The card's waveform: as many bars as a library track's peaks. */
const PEAK_COUNT = 60;
/** How much of a failed response's body the log keeps. */
const ERROR_BODY_CHARS = 500;
/** `waveform_visual` runs -1000..1000. */
const WAVEFORM_FULL_SCALE = 1000;
/**
 * How long ElevenLabs may take (#998). A 3 min piece took about 11 s; both
 * together stay well inside an action's 10 minutes, so a piece past them
 * fails as a timeout instead of the action dying with its hold open.
 */
const PLAN_TIMEOUT_MS = 30_000;
const COMPOSE_TIMEOUT_MS = 4 * 60_000;
/** The longest `composePiece` can take: past it, it has answered or thrown. */
export const PROVIDER_DEADLINE_MS = PLAN_TIMEOUT_MS + COMPOSE_TIMEOUT_MS;

/** A request to ElevenLabs that ran past its deadline. */
export const isTimeout = (err: unknown) =>
	typeof err === "object" &&
	err !== null &&
	"name" in err &&
	(err.name === "TimeoutError" || err.name === "AbortError");

/** What the maker asked for (#1000): the prompt builder makes the request from it. */
export type ComposeRequest = PieceAsk;

export interface Composed {
	/** The MP3, byte for byte as it came: never re-encoded. */
	audio: Uint8Array<ArrayBuffer>;
	c2pa: boolean;
	/** The composition plan used, as JSON. */
	compositionPlan?: string;
	durationMs: number;
	modelId: string;
	peaks?: number[];
	requestId?: string;
	songMetadata?: SongMetadata;
	/** Each sung word's timing; only a piece with lyrics has them. */
	wordTimestamps?: WordTimestamp[];
}

/**
 * The fake answers only where both hold: the deployment sets
 * `PIECES_FAKE_MUSIC=1` (dev and e2e only; prod and staging never do), and
 * it isn't production, as a second lock should the flag ever leak there.
 */
export const usesFakeMusic = () =>
	process.env.PIECES_FAKE_MUSIC === "1" &&
	process.env.CONVEX_ENV !== "production";

export async function composePiece(req: ComposeRequest): Promise<Composed> {
	if (usesFakeMusic()) {
		return await fakeCompose(req);
	}
	return await elevenLabsCompose(req);
}

async function elevenLabsCompose(req: ComposeRequest): Promise<Composed> {
	const apiKey = process.env.ELEVENLABS_MUSIC_API_KEY;
	if (!apiKey) {
		throw new Error("[pieces] ELEVENLABS_MUSIC_API_KEY not set");
	}
	// A maker's section plan is composed as it is (#1001): no plan to ask for.
	const plan = req.sections ? undefined : await planFor(req, apiKey);
	const res = await post(
		`${API}/detailed?output_format=${OUTPUT_FORMAT}`,
		{
			...composeBody(req, plan),
			sign_with_c2pa: SIGN_WITH_C2PA,
			with_waveform_visual: true,
		},
		apiKey,
		COMPOSE_TIMEOUT_MS
	);
	if (!res.ok) {
		const body = await res.text();
		const refusal = refusalOf(body, req);
		if (refusal) {
			throw new PieceRefused(refusal);
		}
		throw new Error(
			`[pieces] ElevenLabs compose failed: ${res.status} ${body.slice(0, ERROR_BODY_CHARS)}`
		);
	}
	const { json, audio } = parseDetailed(
		new Uint8Array(await res.arrayBuffer()),
		res.headers.get("content-type")
	);
	return {
		audio,
		c2pa: SIGN_WITH_C2PA,
		compositionPlan:
			json.composition_plan === undefined
				? undefined
				: JSON.stringify(json.composition_plan),
		durationMs: mp3DurationMs(audio),
		modelId: PIECE_MODEL_ID,
		peaks: peaksOf(json.waveform_visual),
		requestId:
			res.headers.get("song-id") ?? res.headers.get("request-id") ?? undefined,
		songMetadata: songMetadataOf(json.song_metadata),
		wordTimestamps: wordTimestampsOf(json.words_timestamps),
	};
}

/** How many bytes an ID3v2 tag takes before the audio: 0 with none. */
function id3Bytes(mp3: Uint8Array) {
	if (
		mp3.length < ID3_HEADER_BYTES ||
		ID3_MAGIC.some((byte, i) => mp3[i] !== byte)
	) {
		return 0;
	}
	let size = 0;
	for (let i = 0; i < ID3_SIZE_BYTES; i++) {
		size = size * 2 ** ID3_BITS_PER_SIZE_BYTE + mp3[ID3_SIZE_AT + i];
	}
	const footer = mp3[ID3_FLAGS_AT] & ID3_HAS_FOOTER ? ID3_HEADER_BYTES : 0;
	return ID3_HEADER_BYTES + size + footer;
}

/**
 * The bitrate the Layer III frame starting at `at` names in its header, or
 * undefined when no such frame starts there.
 */
function frameKbps(mp3: Uint8Array, at: number) {
	const [sync = 0, versionAndLayer = 0, bitrateAndRate = 0] = mp3.subarray(at);
	const isLayer3 =
		sync === FRAME_SYNC &&
		(versionAndLayer & FRAME_SYNC_REST) === FRAME_SYNC_REST &&
		((versionAndLayer >> LAYER_SHIFT) & TWO_BITS) === LAYER3;
	if (!isLayer3) {
		return;
	}
	const version = (versionAndLayer >> VERSION_SHIFT) & TWO_BITS;
	const table = version === MPEG1 ? MPEG1_KBPS : MPEG2_KBPS;
	return table[bitrateAndRate >> BITRATE_SHIFT] || undefined;
}

/**
 * How long an MP3 plays. It is CBR, so the length follows from the size and
 * the bitrate; the bitrate is the one its own first frame names, not the one
 * asked for, since the charge and the player both read this length. Only a
 * stream whose first frame can't be read is taken at `OUTPUT_FORMAT`'s. A
 * tag before the audio isn't counted as audio.
 */
export function mp3DurationMs(mp3: Uint8Array) {
	const tag = id3Bytes(mp3);
	const kbps = frameKbps(mp3, tag) ?? OUTPUT_KBPS;
	const audioBytes = Math.max(0, mp3.length - tag);
	return Math.round(
		(audioBytes * BITS_PER_BYTE * MS_PER_S) / (kbps * BITS_PER_KBIT)
	);
}

const post = (url: string, body: unknown, apiKey: string, timeoutMs: number) =>
	fetch(url, {
		body: JSON.stringify(body),
		headers: { "content-type": "application/json", "xi-api-key": apiKey },
		method: "POST",
		signal: AbortSignal.timeout(timeoutMs),
	});

/**
 * ElevenLabs' plan for the piece (free, but rate limited), as it came: the
 * prompt builder fits it to the length paid for, or composes from the
 * prompt when it can't. Undefined when none comes. Words it refuses throw
 * `PieceRefused` (#999): composing them would only be refused again. A
 * refusal status for any other reason is a plan that didn't come.
 */
async function planFor(req: ComposeRequest, apiKey: string): Promise<unknown> {
	try {
		const res = await post(
			`${API}/plan`,
			planBody(req),
			apiKey,
			PLAN_TIMEOUT_MS
		);
		if (!res.ok) {
			const refusal = refusalOf(await res.text(), req);
			if (refusal) {
				throw new PieceRefused(refusal);
			}
			console.warn(`[pieces] ElevenLabs plan failed: ${res.status}`);
			return;
		}
		return await res.json();
	} catch (err) {
		if (err instanceof PieceRefused) {
			throw err;
		}
		console.warn("[pieces] ElevenLabs plan failed", err);
	}
}

interface DetailedJson {
	composition_plan?: unknown;
	song_metadata?: unknown;
	waveform_visual?: unknown;
	words_timestamps?: unknown;
}

/**
 * Splits detailed compose's `multipart/mixed` body into its JSON part and its
 * audio part. The boundary comes from the content type, else the first line.
 */
export function parseDetailed(
	body: Uint8Array<ArrayBuffer>,
	contentType: string | null
): { json: DetailedJson; audio: Uint8Array<ArrayBuffer> } {
	// One character per byte, so an index into the text is one into the body.
	const text = new TextDecoder("latin1").decode(body);
	const boundary =
		BOUNDARY_PARAM.exec(contentType ?? "")?.[1] ??
		text.slice(0, text.search(LINE_BREAK)).replace(LEADING_DASHES, "");
	const delimiter = `--${boundary}`;
	let json: DetailedJson | undefined;
	let audio: Uint8Array<ArrayBuffer> | undefined;
	let at = text.indexOf(delimiter);
	while (at !== -1) {
		const partStart = at + delimiter.length;
		if (text.startsWith("--", partStart)) {
			break;
		}
		const next = text.indexOf(`\n${delimiter}`, partStart);
		const end = next === -1 ? text.length : next;
		const split = BLANK_LINE.exec(text.slice(partStart, end));
		if (split) {
			const part = text.slice(partStart, end);
			const headers = part.slice(0, split.index).toLowerCase();
			const bodyStart = partStart + split.index + split[0].length;
			// The part's own trailing CRLF belongs to the delimiter.
			const bodyEnd = text[end - 1] === "\r" ? end - 1 : end;
			if (headers.includes("application/json")) {
				// The offsets are bytes; the JSON itself is UTF-8 (titles like "Café").
				json = JSON.parse(
					new TextDecoder().decode(body.slice(bodyStart, bodyEnd))
				);
			} else if (headers.includes("audio/")) {
				audio = body.slice(bodyStart, bodyEnd);
			}
		}
		at = next === -1 ? -1 : next + 1;
	}
	if (!(json && audio?.length)) {
		throw new Error("[pieces] detailed compose: no JSON or audio part");
	}
	return { audio, json };
}

const strings = (value: unknown) =>
	Array.isArray(value)
		? value.filter((s): s is string => typeof s === "string")
		: [];

const optional = <T>(value: unknown, type: "string" | "boolean") =>
	typeof value === type ? (value as T) : undefined;

function songMetadataOf(value: unknown): Composed["songMetadata"] {
	if (typeof value !== "object" || value === null) {
		return;
	}
	const m = value as Record<string, unknown>;
	const title = optional<string>(m.title, "string")?.trim();
	return {
		description: optional<string>(m.description, "string"),
		genres: strings(m.genres),
		isExplicit: optional<boolean>(m.is_explicit, "boolean"),
		languages: strings(m.languages),
		title: title || undefined,
	};
}

/** `waveform_visual` (4 a second, ±1000) folded into PEAK_COUNT bars, 0–1. */
function peaksOf(value: unknown): number[] | undefined {
	const samples = Array.isArray(value)
		? value.filter((n): n is number => typeof n === "number")
		: [];
	if (samples.length < PEAK_COUNT) {
		return;
	}
	const per = samples.length / PEAK_COUNT;
	return Array.from({ length: PEAK_COUNT }, (_, i) => {
		const bin = samples.slice(Math.floor(i * per), Math.floor((i + 1) * per));
		const peak = Math.max(...bin.map((n) => Math.abs(n)));
		return Math.min(1, peak / WAVEFORM_FULL_SCALE);
	});
}

/**
 * `words_timestamps` (`[{ word, start_ms, end_ms }]`, probed 2026-12-04) as
 * the piece keeps them; an item it can't read is dropped, and none at all
 * is undefined.
 */
export function wordTimestampsOf(value: unknown): WordTimestamp[] | undefined {
	if (!Array.isArray(value)) {
		return;
	}
	const words = value.flatMap((item): WordTimestamp[] => {
		const w = typeof item === "object" && item !== null ? item : {};
		const { word, start_ms, end_ms } = w as Record<string, unknown>;
		return typeof word === "string" &&
			typeof start_ms === "number" &&
			typeof end_ms === "number"
			? [{ endMs: end_ms, startMs: start_ms, word }]
			: [];
	});
	return words.length > 0 ? words : undefined;
}
