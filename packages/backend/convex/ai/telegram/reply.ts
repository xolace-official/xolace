import {
	extractTextFromResponse,
	getAnthropicClient,
	thinkingOff,
} from "../providers/anthropic";
import { talkModel } from "../talk/turn";
import {
	buildReplyPrompt,
	type ReplyInput,
	type ReplyPrompt,
	shapeReply,
} from "./replyPrompt";

export const TELEGRAM_REPLY_MODEL = talkModel(undefined);

const REPLY_MAX_TOKENS = 300;
const REQUEST_OPTIONS = { maxRetries: 2, timeout: 15_000 };
const SHAPE_ATTEMPTS = 2;

export async function writeRaw(prompt: ReplyPrompt): Promise<string> {
	const response = await getAnthropicClient().messages.create(
		{
			max_tokens: REPLY_MAX_TOKENS,
			messages: [{ content: prompt.user, role: "user" }],
			model: TELEGRAM_REPLY_MODEL,
			system: prompt.system,
			thinking: thinkingOff(TELEGRAM_REPLY_MODEL),
		},
		REQUEST_OPTIONS
	);
	return extractTextFromResponse(response);
}

export async function writeReply(input: ReplyInput): Promise<string | null> {
	const prompt = buildReplyPrompt(input);
	for (let attempt = 0; attempt < SHAPE_ATTEMPTS; attempt++) {
		let raw: string;
		try {
			raw = await writeRaw(prompt);
		} catch (error) {
			console.error("[telegram] reply model failed", error);
			return null;
		}
		const shaped = shapeReply(raw, { reach: input.reach });
		if (shaped.ok) {
			return shaped.text;
		}
		console.warn("[telegram] reply broke its shape", {
			attempt,
			reach: input.reach,
			reason: shaped.reason,
		});
	}
	return null;
}
