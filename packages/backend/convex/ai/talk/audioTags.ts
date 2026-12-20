export const AUDIO_TAGS = [
	"laughs",
	"whispers",
	"sighs",
	"slow",
	"excited",
] as const;

const ALLOWED = new Set<string>(AUDIO_TAGS);
const MAX_HELD = 64;

export function createTagFilter() {
	let held = "";
	return {
		flush(): string {
			const rest = held;
			held = "";
			return rest;
		},
		push(s: string): string {
			let out = "";
			for (const ch of s) {
				if (ch === "[") {
					out += held;
					held = "[";
				} else if (held) {
					held += ch;
					if (ch === "]") {
						if (ALLOWED.has(held.slice(1, -1).trim().toLowerCase())) {
							out += held;
						}
						held = "";
					} else if (held.length > MAX_HELD) {
						out += held;
						held = "";
					}
				} else {
					out += ch;
				}
			}
			return out;
		},
	};
}

const TAG_RE = new RegExp(
	`\\s*\\[\\s*(?:${AUDIO_TAGS.join("|")})\\s*\\]\\s*`,
	"gi"
);

export const stripAudioTags = (s: string) => s.replace(TAG_RE, " ").trim();
