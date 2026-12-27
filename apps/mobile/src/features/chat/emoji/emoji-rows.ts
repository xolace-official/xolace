import { Platform } from "react-native";
import { CAME_WITH, EMOJI } from "./emoji-data";

export type EmojiGroup = keyof typeof EMOJI;
export type EmojiRow =
	| { emoji: string[]; id: string; kind: "emoji" }
	| { id: string; kind: "group"; name: EmojiGroup };

export const COLUMNS = 7;
/** Unicode's own, which people know from their keyboard. The data's keys are sorted by the linter. */
const ORDER: EmojiGroup[] = [
	"smileys",
	"people",
	"nature",
	"food",
	"travel",
	"activities",
	"objects",
	"symbols",
	"flags",
];

/** The version of Emoji each system came with, the newest first. Its font has nothing later. */
const DRAWS = {
	android: [
		[36, 16],
		[35, 15.1],
		[34, 15],
		[33, 14],
		[31, 13.1],
		[30, 13],
		[29, 12],
		[28, 11],
		[26, 5],
	],
	ios: [
		[18.4, 16],
		[17.4, 15.1],
		[16.4, 15],
		[15.4, 14],
	],
} as const;
const OLDEST = { android: 4, ios: 13.1 } as const;

/** `version` as React Native gives it: "18.3.1" on iOS, the API level on Android. */
export function emojiRows(os: "android" | "ios", version: number | string) {
	const [major = 0, minor = 0] = String(version).split(".").map(Number);
	const system = major + minor / 10;
	const draws = DRAWS[os].find(([from]) => system >= from)?.[1] ?? OLDEST[os];
	const later = new Set(
		CAME_WITH.flatMap(([came, emoji]) => (came > draws ? emoji.split(" ") : []))
	);
	const rows: EmojiRow[] = [];
	const groups: { at: number; name: EmojiGroup }[] = [];
	for (const name of ORDER) {
		groups.push({ at: rows.length, name });
		rows.push({ id: name, kind: "group", name });
		const all = EMOJI[name].split(" ").filter((one) => !later.has(one));
		for (let from = 0; from < all.length; from += COLUMNS) {
			const emoji = all.slice(from, from + COLUMNS);
			rows.push({ emoji, id: emoji.join(""), kind: "emoji" });
		}
	}
	return { groups, rows };
}

let here: ReturnType<typeof emojiRows> | undefined;

/** What this phone can draw, worked out the first time the grid opens. */
export function emojiHere() {
	here ??= emojiRows(
		Platform.OS === "ios" ? "ios" : "android",
		Platform.Version
	);
	return here;
}
