import { type OpenAIMessage, textOf } from "../ai/talk/openaiCompat";
import { hasSpokenContent } from "../lib/shared";

export interface TalkLine {
	role: "person" | "companion";
	text: string;
}

export const MAX_TALK_INPUT = 20_000;

/**
 * ElevenLabs transcribes noise it can't make out as "..." : a person line
 * with no letters or digits (any script) said nothing.
 */
const said = (l: TalkLine) => l.role !== "person" || hasSpokenContent(l.text);

/**
 * The talk as ElevenLabs resends it every turn: both sides' spoken text in
 * order. The agent's prompt, tool calls and tool results are not the talk.
 */
export function talkLines(messages: OpenAIMessage[]): TalkLine[] {
	const lines: TalkLine[] = [];
	for (const m of messages) {
		if (m.role !== "user" && m.role !== "assistant") {
			continue;
		}
		const text = textOf(m.content).trim();
		const line: TalkLine = {
			role: m.role === "user" ? "person" : "companion",
			text,
		};
		if (text && said(line)) {
			lines.push(line);
		}
	}
	return lines;
}

export function personText(lines: TalkLine[]): string {
	const text = lines
		.filter((l) => l.role === "person" && said(l))
		.map((l) => l.text)
		.join("\n")
		.trim();
	return text.length > MAX_TALK_INPUT ? text.slice(-MAX_TALK_INPUT) : text;
}
