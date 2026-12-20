import type { MemoryItemType } from "../../memory/itemValidators";

export interface CorrectableItem {
	ref: string;
	text: string;
	type: MemoryItemType;
}

export interface CorrectionPrompt {
	system: string;
	user: string;
}

const SYSTEM = `Xolace keeps a short list of memory items about one person: plain sentences about their life, in the third person. Below are those items and what the person just said. Find each item their words correct: they say plainly that what Xolace keeps is wrong, or no longer true, and say what is true instead.

A correction is about a fact: who someone is, what happened, where they live or work, what they like. Never treat as a correction:
- a feeling or a mood, today or any day: two hard Sundays never contradict each other, and feeling better now does not undo feeling low then;
- something new that sits beside an item without saying it was wrong;
- a guess of yours about what they meant;
- anything they did not say themselves.

For each correction give:
- "ref": the item it corrects;
- "text": the item as it is now true, one sentence in the third person, in the same style;
- "quote": their exact words that correct it, copied character for character, as short as still shows it.

Reply with JSON only: {"corrections":[{"ref":"i1","text":"...","quote":"..."}]}, and {"corrections":[]} when nothing they said corrects an item.`;

export function buildCorrectionPrompt(input: {
	words: string;
	items: CorrectableItem[];
}): CorrectionPrompt {
	const items = input.items
		.map((i) => `- ${i.ref} [${i.type}]: ${i.text}`)
		.join("\n");
	return {
		system: SYSTEM,
		user: `Memory items:\n${items}\n\nWhat they just said:\n${input.words}`,
	};
}

export interface ProposedCorrection {
	quote: string;
	ref: string;
	text: string;
}

export function parseCorrectionReply(
	raw: string,
	refs: string[]
): ProposedCorrection[] {
	const known = new Set(refs);
	const seen = new Set<string>();
	return jsonCorrections(raw).flatMap((entry): ProposedCorrection[] => {
		if (typeof entry !== "object" || entry === null) {
			return [];
		}
		const e = entry as Record<string, unknown>;
		const ref = typeof e.ref === "string" ? e.ref : "";
		const text = typeof e.text === "string" ? e.text.trim() : "";
		const quote = typeof e.quote === "string" ? e.quote.trim() : "";
		if (!(known.has(ref) && text && quote) || seen.has(ref)) {
			return [];
		}
		seen.add(ref);
		return [{ quote, ref, text }];
	});
}

function jsonCorrections(raw: string): unknown[] {
	const start = raw.indexOf("{");
	const end = raw.lastIndexOf("}");
	if (start === -1 || end <= start) {
		return [];
	}
	try {
		const parsed: unknown = JSON.parse(raw.slice(start, end + 1));
		const { corrections } = parsed as { corrections?: unknown };
		return Array.isArray(corrections) ? corrections : [];
	} catch {
		return [];
	}
}

export interface CorrectionHeard {
	now: string;
	was: string;
}

const HOW_TO_TAKE_IT_IN =
	"take it in with one quiet line, the way a friend would, then carry on from what is true now. No thanks, no apology, no fuss over it, and never mention memory, notes or a profile.";

function correctionLines(corrections: CorrectionHeard[]): string {
	return corrections
		.map((c) => `- It was: ${c.was}\n  It is: ${c.now}`)
		.join("\n");
}

export function correctionNote(corrections: CorrectionHeard[]): string {
	if (corrections.length === 0) {
		return "";
	}
	return `\n## They Just Corrected Something Xolace Had Wrong\n${correctionLines(corrections)}\nIn the mirror, ${HOW_TO_TAKE_IT_IN} The line is part of the mirror, inside its sentence limit; the rest of the mirror is about tonight.\n`;
}
