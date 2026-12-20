const EMOTION_ADJECTIVE: Readonly<Record<string, string>> = {
	anger: "angry",
	anxiety: "anxious",
	calm: "calm",
	confusion: "confused",
	demotivation: "flat",
	disappointment: "disappointed",
	disgust: "disgusted",
	embarrassment: "embarrassed",
	exhaustion: "exhausted",
	fear: "afraid",
	frustration: "frustrated",
	gratitude: "grateful",
	grief: "grieving",
	guilt: "guilty",
	homesickness: "homesick",
	hope: "hopeful",
	hopelessness: "hopeless",
	joy: "glad",
	loneliness: "lonely",
	numbness: "numb",
	overwhelm: "overwhelmed",
	pride: "proud",
	regret: "regretful",
	relief: "relieved",
	sadness: "sad",
	"self-doubt": "doubting itself",
	shame: "ashamed",
	stress: "stressed",
	surprise: "startled",
	uncertainty: "unsure",
};

export function emotionAdjective(emotion: string): string | undefined {
	const key = emotion.trim().toLowerCase();
	return Object.hasOwn(EMOTION_ADJECTIVE, key)
		? EMOTION_ADJECTIVE[key]
		: undefined;
}

const SENTENCE_END = /(?<=[.!?…]["”’)]?)\s+(?=["“‘(]?\p{Lu})/u;

export function firstSentence(text: string): string {
	const cleaned = text.replace(/\s+/g, " ").trim();
	return cleaned.split(SENTENCE_END)[0]?.trim() ?? "";
}

const APOSTROPHE = /(\p{L})'(\p{L})/gu;
const DOUBLE_QUOTED = /"([^"]+)"/g;

export function typeset(text: string): string {
	return text.replace(APOSTROPHE, "$1’$2").replace(DOUBLE_QUOTED, "“$1”");
}

const LOWER_I = /(^|[^\p{L}'’])i(?=$|[^\p{L}])/gu;

export function tidyPhrase(phrase: string): string {
	return typeset(phrase.replace(LOWER_I, "$1I"));
}

const APOSTROPHES = /['’‘`]/g;
const NOT_A_WORD = /[^\p{L}\p{N}]+/gu;

function bareWords(text: string): string {
	return text
		.toLowerCase()
		.replace(APOSTROPHES, "")
		.replace(NOT_A_WORD, " ")
		.trim();
}

export function saidByUser(phrase: string, userText: string): boolean {
	const said = bareWords(phrase);
	return said !== "" && ` ${bareWords(userText)} `.includes(` ${said} `);
}

export function slotKeysToFill(
	steps: readonly { slotKeys?: readonly string[] }[],
	{ fallbackMirror }: { fallbackMirror: boolean }
): string[] {
	const keys = new Set(steps.flatMap((s) => s.slotKeys ?? []));
	if (fallbackMirror) {
		keys.delete("mirror_line");
	}
	return [...keys];
}
