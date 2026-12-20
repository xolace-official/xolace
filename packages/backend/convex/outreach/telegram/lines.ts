import { type Infer, v } from "convex/values";
import { internal } from "../../_generated/api";
import { type ActionCtx, internalAction } from "../../_generated/server";
import { botApi, TelegramApiError } from "./botApi";
import {
	ACCOUNT_DELETED,
	EXPIRED_LINK_REPLY,
	GOODBYE_APP,
	HELP,
	LINKED_COMMANDS,
	MEDIA_ONLY_REPLY,
	OLD_CHAT,
	RELINKED,
	REVOKED_REPLY,
	STOP_REPLY,
	STRANGER_REPLY,
	WELCOME,
} from "./copy";

const FORBIDDEN = 403;

const lineKindValidator = v.union(
	v.literal("account_deleted"),
	v.literal("expired"),
	v.literal("goodbye_app"),
	v.literal("help"),
	v.literal("media_only"),
	v.literal("old_chat"),
	v.literal("relinked"),
	v.literal("revoked"),
	v.literal("stop"),
	v.literal("stranger"),
	v.literal("welcome")
);

export const lineValidator = v.object({
	chatId: v.string(),
	kind: lineKindValidator,
	linkedAt: v.optional(v.number()),
});
export type Line = Infer<typeof lineValidator>;

const LINES: Record<
	Line["kind"],
	{ commands?: "delete" | "set"; text: string; toLinkedChat: boolean }
> = {
	account_deleted: {
		commands: "delete",
		text: ACCOUNT_DELETED,
		toLinkedChat: false,
	},
	expired: { text: EXPIRED_LINK_REPLY, toLinkedChat: false },
	goodbye_app: { commands: "delete", text: GOODBYE_APP, toLinkedChat: false },
	help: { text: HELP, toLinkedChat: true },
	media_only: { text: MEDIA_ONLY_REPLY, toLinkedChat: true },
	old_chat: { commands: "delete", text: OLD_CHAT, toLinkedChat: false },
	relinked: { commands: "set", text: RELINKED, toLinkedChat: true },
	revoked: { text: REVOKED_REPLY, toLinkedChat: false },
	stop: { commands: "delete", text: STOP_REPLY, toLinkedChat: false },
	stranger: { text: STRANGER_REPLY, toLinkedChat: false },
	welcome: { commands: "set", text: WELCOME, toLinkedChat: true },
};

const forbidden = (error: unknown) =>
	error instanceof TelegramApiError && error.errorCode === FORBIDDEN;

async function sendLine(ctx: ActionCtx, line: Line): Promise<void> {
	const { toLinkedChat } = LINES[line.kind];
	const sentSince = Date.now();
	try {
		const message = await botApi.sendMessage({
			chat_id: line.chatId,
			protect_content: true,
			text: LINES[line.kind].text,
		});
		await ctx.runMutation(internal.outreach.telegram.lifecycle.recordSent, {
			chatId: line.chatId,
			messageId: String(message.message_id),
			...(toLinkedChat && { forLink: true, sentSince }),
		});
	} catch (error) {
		if (forbidden(error)) {
			if (LINES[line.kind].toLinkedChat) {
				await ctx.runMutation(
					internal.outreach.telegram.lifecycle.markUnreachable,
					{ chatId: line.chatId, linkedAt: line.linkedAt }
				);
			}
			return;
		}
		console.error(`Telegram ${line.kind} line failed`, error);
		return;
	}
	const scope = { chat_id: line.chatId, type: "chat" as const };
	try {
		const { commands } = LINES[line.kind];
		if (commands === "set") {
			await botApi.setMyCommands({ commands: [...LINKED_COMMANDS], scope });
		} else if (commands === "delete") {
			// Back to the bot's default commands.
			await botApi.deleteMyCommands({ scope });
		}
	} catch (error) {
		if (!forbidden(error)) {
			console.error("Telegram chat commands failed", error);
		}
	}
}

export async function sendLines(
	ctx: ActionCtx,
	lines: readonly Line[]
): Promise<void> {
	for (const line of lines) {
		await sendLine(ctx, line);
	}
}

export const send = internalAction({
	args: { lines: v.array(lineValidator) },
	handler: async (ctx, { lines }) => {
		await sendLines(ctx, lines);
		return null;
	},
	returns: v.null(),
});
