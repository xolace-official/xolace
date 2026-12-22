import type { Id } from "@xolace/backend/dataModel";
import { NO_WORDS, type PlanSections, type Words } from "./words-model";

/**
 * The composer's unsent words, kept on the device (#1008): the words, the
 * length and Lyrics chip, the plan, whether the maker picked the length,
 * and the piece Make again put them back from. Tagged with the account
 * that wrote them, like letters' device memory, and stamped with when
 * (`Stamp`), so a wipe or deletion that began later drops them.
 */
export interface Composing {
	/** The piece Make again put these words back from (#1007), until one starts. */
	madeFrom: Id<"pieces"> | null;
	/** The maker picked a length: Lyrics no longer moves it (#1000). */
	picked: boolean;
	words: Words;
}

export type KeptWords = Composing & {
	owner: string | null;
	/** When they last changed, by the phone's clock; 0 for none. */
	savedAt: number;
	/**
	 * How far Xolace's clock was ahead of the phone's when they were saved
	 * (`server-clock.ts`): with it `savedAt` reads on Xolace's clock whatever
	 * the phone's clock does afterwards. Null when it wasn't known yet.
	 */
	savedOffset: number | null;
};

/** When words change: the phone's time, and Xolace's lead on it if known. */
export interface Stamp {
	now: number;
	offset: number | null;
}

const SLOT_LENGTH_S = 60;

const NOTHING: Composing = { madeFrom: null, picked: false, words: NO_WORDS };

/**
 * What a twig's composer opens with (#1010) before its draft is in, and a
 * kit's (#1239) under its "for when…": an instrumental of 1 min, the length
 * counted as picked so Lyrics won't move it.
 */
export const SLOT_START: Composing = {
	madeFrom: null,
	picked: true,
	words: { ...NO_WORDS, lengthS: SLOT_LENGTH_S, lyricsOn: false },
};

/** No words, for `owner`. */
export const nothingKept = (owner: string | null): KeptWords => ({
	...NOTHING,
	owner,
	savedAt: 0,
	savedOffset: null,
});

const isRecord = (v: unknown): v is Record<string, unknown> =>
	typeof v === "object" && v !== null;
const isNumber = (v: unknown): v is number =>
	typeof v === "number" && Number.isFinite(v);
const isStrings = (v: unknown): v is string[] =>
	Array.isArray(v) && v.every((s) => typeof s === "string");

const isPart = (v: unknown) =>
	isRecord(v) &&
	typeof v.name === "string" &&
	isNumber(v.weight) &&
	isStrings(v.styles) &&
	(v.lines === undefined || typeof v.lines === "string");

const isPlan = (v: unknown): v is PlanSections =>
	isRecord(v) &&
	isStrings(v.styles) &&
	Array.isArray(v.sections) &&
	v.sections.every(isPart);

const isWords = (v: unknown): v is Words =>
	isRecord(v) &&
	typeof v.description === "string" &&
	isNumber(v.lengthS) &&
	typeof v.lyrics === "string" &&
	typeof v.lyricsOn === "boolean" &&
	(v.sections === null || isPlan(v.sections));

/**
 * What the device kept, or nothing if it doesn't read as words. Words kept
 * without `savedOffset` (a build before it) read as saved with none known.
 */
export function validKeptWords(stored: unknown): KeptWords {
	if (!isRecord(stored)) {
		return nothingKept(null);
	}
	const { madeFrom, owner, picked, savedAt, savedOffset, words } = stored;
	const ok =
		(owner === null || typeof owner === "string") &&
		isNumber(savedAt) &&
		typeof picked === "boolean" &&
		(madeFrom === null || typeof madeFrom === "string") &&
		isWords(words);
	return ok
		? {
				madeFrom: madeFrom as Id<"pieces"> | null,
				owner,
				picked,
				savedAt,
				savedOffset: isNumber(savedOffset) ? savedOffset : null,
				words,
			}
		: nothingKept(null);
}

/** Only their owner sees them: signed out, or another account, sees none. */
export const keptWordsFor = (k: KeptWords, owner: string | null): KeptWords =>
	k.owner === owner ? k : nothingKept(owner);

/** A change to `owner`'s words, stamped `at`; another account's words go. */
export function withChange(
	k: KeptWords,
	owner: string,
	at: Stamp,
	change: (s: Composing) => Partial<Composing>
): KeptWords {
	const mine = keptWordsFor(k, owner);
	return {
		...mine,
		...change(mine),
		owner,
		savedAt: at.now,
		savedOffset: at.offset,
	};
}

/**
 * A piece started from them (#999): the words, lyrics and plan go, with the
 * piece they were made again from; the length and the Lyrics chip stay.
 */
export const afterStart = (k: KeptWords, owner: string, at: Stamp): KeptWords =>
	withChange(k, owner, at, (s) => ({
		madeFrom: null,
		words: { ...s.words, description: "", lyrics: "", sections: null },
	}));

/**
 * Xolace began erasing this account's content at `erasedAt` (a data wipe,
 * or deletion's drain): words saved before it go, wherever they were
 * written. Null: never erased. `erasedAt` is on Xolace's clock and
 * `savedAt` on the phone's, so the save is put on Xolace's with the offset
 * kept from when it was saved. Only words saved with none use `offset`,
 * the one measured now, which is right unless the phone's clock was moved
 * since; with neither, they stay until one is known.
 */
export function afterErased(
	k: KeptWords,
	erasedAt: number | null,
	offset: number | null
): KeptWords {
	const ahead = k.savedOffset ?? offset;
	if (erasedAt === null || ahead === null) {
		return k;
	}
	return erasedAt > k.savedAt + ahead ? nothingKept(k.owner) : k;
}

/** Whether there's anything the maker wrote, worth asking the server about. */
export const wordsKept = ({ madeFrom, words }: KeptWords): boolean =>
	madeFrom !== null ||
	words.description.trim() !== "" ||
	words.lyrics.trim() !== "" ||
	words.sections !== null;
