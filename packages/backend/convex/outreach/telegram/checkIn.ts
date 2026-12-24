import { type Infer, v } from "convex/values";
import { internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import {
	type ActionCtx,
	internalAction,
	internalQuery,
	type MutationCtx,
	type QueryCtx,
} from "../../_generated/server";
import {
	type Anchor,
	type AnchorAnswer,
	anchorAnswerValidator,
} from "../../followUps/anchors";
import { declineCore } from "../../followUps/eventCheckIn";
import { anchorVersion } from "../../followUps/eventVersion";
import { heldAnchorWithItem, heldCardText } from "../../followUps/rewrite";
import { triedInPublic } from "../../kits/triedWords";
import { touchesCare } from "../../memory/itemPolicy";
import type { FollowUpTier } from "../validators";
import { appLink, checkInLink } from "./appLinks";
import {
	botApi,
	FORBIDDEN,
	SECOND_MS,
	TelegramApiError,
	TOO_MANY_REQUESTS,
} from "./botApi";
import {
	ANSWER_BUTTONS,
	CHECK_IN_CLOSED,
	CHECK_IN_CLOSED_TOAST,
	CHECKED_IN,
	CHECKED_IN_ANCHORED,
	DECLINE_MOMENT_BUTTON,
	MOMENT_DECLINED,
	nudgeFirstLine,
	OPEN_XOLACE_BUTTON,
	REVEAL_BUTTON,
	SUPPORT_RESOURCES_BUTTON,
} from "./copy";

const MAX_NUDGES_PER_CARD = 10;
const MAX_DELIVERIES_PER_NUDGE = 10;
const MAX_OPEN_PER_CHAT = 20;

const OPEN_CARD_STATUSES = new Set<Doc<"follow_up_cards">["status"]>([
	"pending",
	"ready",
	"shown",
]);

export const isCardOpen = (card: Doc<"follow_up_cards"> | null) =>
	card !== null && OPEN_CARD_STATUSES.has(card.status);

const TAP_ACTIONS = {
	h: "heavier",
	l: "lighter",
	r: "reveal",
	s: "still_here",
} as const;
type TapLetter = keyof typeof TAP_ACTIONS;
export type TapAction = (typeof TAP_ACTIONS)[TapLetter];

const LETTER_OF: Record<TapAction, TapLetter> = {
	heavier: "h",
	lighter: "l",
	reveal: "r",
	still_here: "s",
};

/**
 * Telegram's limit: 64 bytes. A feeling answer or the reveal (messages
 * already in chats still carry these): a letter and the delivery id.
 */
const CALLBACK_DATA = /^([hlrs]):([A-Za-z0-9_-]{1,62})$/;
/** "Don't check in about this", on a moment's check-in. */
const DECLINE_CALLBACK_DATA = /^d:([A-Za-z0-9_-]{1,62})$/;
const ANCHOR_CALLBACK_DATA = /^a:([a-z_]{1,15}):([A-Za-z0-9_-]{1,46})$/;
const CALLBACK_DATA_MAX_BYTES = 64;

const ANCHOR_ANSWERS: ReadonlySet<string> = new Set(
	anchorAnswerValidator.members.map((m) => m.value)
);
const isAnchorAnswer = (value: string): value is AnchorAnswer =>
	ANCHOR_ANSWERS.has(value);

export function callbackData(
	action: TapAction,
	deliveryId: Id<"outreach_deliveries">
): string {
	return `${LETTER_OF[action]}:${deliveryId}`;
}

export function anchorCallbackData(
	answer: AnchorAnswer,
	deliveryId: Id<"outreach_deliveries">
): string | null {
	const data = `a:${answer}:${deliveryId}`;
	return data.length <= CALLBACK_DATA_MAX_BYTES &&
		ANCHOR_CALLBACK_DATA.test(data)
		? data
		: null;
}

const isTapLetter = (value: string): value is TapLetter =>
	Object.hasOwn(TAP_ACTIONS, value);

export type ParsedTap =
	| { action: TapAction; deliveryId: string }
	| { action: "anchor"; answer: AnchorAnswer; deliveryId: string }
	| { action: "decline"; deliveryId: string };

export function parseCallbackData(data: string | undefined): ParsedTap | null {
	const declined = data?.match(DECLINE_CALLBACK_DATA)?.[1];
	if (declined) {
		return { action: "decline", deliveryId: declined };
	}
	const anchored = data?.match(ANCHOR_CALLBACK_DATA);
	if (anchored) {
		const [, answer, deliveryId] = anchored;
		return answer && deliveryId && isAnchorAnswer(answer)
			? { action: "anchor", answer, deliveryId }
			: null;
	}
	const match = data?.match(CALLBACK_DATA);
	if (!match) {
		return null;
	}
	const [, letter, deliveryId] = match;
	if (!(letter && deliveryId && isTapLetter(letter))) {
		return null;
	}
	return { action: TAP_ACTIONS[letter], deliveryId };
}

export const buttonValidator = v.object({
	callback_data: v.optional(v.string()),
	text: v.string(),
	url: v.optional(v.string()),
});
export type Button = Infer<typeof buttonValidator>;
export type Keyboard = Button[][];

export const entityValidator = v.object({
	length: v.number(),
	offset: v.number(),
	type: v.literal("blockquote"),
});

export type AnswerAction = keyof typeof ANSWER_BUTTONS;

export function offeredAnswers(tier: FollowUpTier): readonly AnswerAction[] {
	return tier === "acute"
		? ["lighter", "still_here"]
		: ["lighter", "still_here", "heavier"];
}

export const tierOf = (
	outreach: Doc<"outreach">,
	card: Doc<"follow_up_cards">
): FollowUpTier => outreach.tier ?? card.tier;

export const isCarefulCheckIn = (
	tier: FollowUpTier,
	card: Pick<Doc<"follow_up_cards">, "escalationDerived">
): boolean => tier === "acute" || card.escalationDerived;

export interface RevealedAnchor {
	answers: { answer: AnchorAnswer; label: string }[];
	question: string;
}

const offeredOf = (anchor: Anchor): RevealedAnchor["answers"] =>
	anchor.answers.flatMap(({ answer, label, response }) =>
		response ? [{ answer, label }] : []
	);

export async function revealedAnchor(
	ctx: QueryCtx,
	card: Doc<"follow_up_cards">,
	tier: FollowUpTier,
	now: number
): Promise<RevealedAnchor | null> {
	if (isCarefulCheckIn(tier, card)) {
		return null;
	}
	const { anchor, item } = await heldAnchorWithItem(
		ctx,
		card,
		now,
		await anchorVersion(ctx, card, now)
	);
	if (card.stressExperiment && item) {
		return {
			answers: offeredOf(anchor),
			question: await triedInPublic(ctx, item),
		};
	}
	if (
		anchor.kind === "mirror" ||
		touchesCare([
			anchor.question,
			item?.text,
			item?.quote,
			item?.event?.name,
			item?.tool?.name,
		])
	) {
		return null;
	}
	const answers = offeredOf(anchor);
	return answers.length > 0 ? { answers, question: anchor.question } : null;
}

const ANCHOR_ANSWERS_PER_ROW = 2;

function answerRows(args: {
	anchor?: RevealedAnchor;
	deliveryId: Id<"outreach_deliveries">;
	tier: FollowUpTier;
}): Keyboard {
	if (!args.anchor) {
		return [
			offeredAnswers(args.tier).map((answer) => ({
				callback_data: callbackData(answer, args.deliveryId),
				text: ANSWER_BUTTONS[answer],
			})),
		];
	}
	const buttons = args.anchor.answers.flatMap(({ answer, label }) => {
		const data = anchorCallbackData(answer, args.deliveryId);
		return data ? [{ callback_data: data, text: label }] : [];
	});
	const rows: Keyboard = [];
	for (let i = 0; i < buttons.length; i += ANCHOR_ANSWERS_PER_ROW) {
		rows.push(buttons.slice(i, i + ANCHOR_ANSWERS_PER_ROW));
	}
	return rows;
}

/**
 * An event check-in's message (#1249): the moment's "Don't check in about
 * this", answers shown or not, and Open Xolace on the card's check-in.
 */
export interface EventCheckInButtons {
	cardId: Id<"follow_up_cards">;
	declinable: boolean;
}

export function eventCheckInButtons(
	outreach: Doc<"outreach">,
	card: Doc<"follow_up_cards"> | null
): EventCheckInButtons | undefined {
	return outreach.intent === "event_check_in" && card
		? { cardId: card._id, declinable: card.checkInKind === "moment" }
		: undefined;
}

export const isCheckInOutreach = (outreach: Doc<"outreach"> | null) =>
	outreach?.intent === "nudge" ||
	(outreach?.intent === "event_check_in" && outreach.followUpId !== undefined);

export function checkInMessage(args: {
	anchor?: RevealedAnchor;
	cardText?: string;
	deliveryId: Id<"outreach_deliveries">;
	escalationDerived: boolean;
	eventCheckIn?: EventCheckInButtons;
	firstLine: string;
	tier: FollowUpTier;
}): {
	entities?: Infer<typeof entityValidator>[];
	keyboard: Keyboard;
	text: string;
} {
	const quote = args.anchor?.question ?? args.cardText;
	const keyboard = answerRows(args);
	if (quote === undefined) {
		keyboard.push([
			{
				callback_data: callbackData("reveal", args.deliveryId),
				text: REVEAL_BUTTON,
			},
		]);
	}
	if (args.eventCheckIn?.declinable) {
		keyboard.push([
			{
				callback_data: `d:${args.deliveryId}`,
				text: DECLINE_MOMENT_BUTTON,
			},
		]);
	}
	if (args.escalationDerived) {
		keyboard.push([
			{ text: SUPPORT_RESOURCES_BUTTON, url: appLink("support") },
		]);
	}
	if (args.eventCheckIn) {
		keyboard.push([
			{
				text: OPEN_XOLACE_BUTTON,
				url: checkInLink(args.eventCheckIn.cardId),
			},
		]);
	}
	if (quote === undefined) {
		return { keyboard, text: args.firstLine };
	}
	// Offsets are UTF-16 code units, as JS strings count them.
	const offset = args.firstLine.length + 2;
	return {
		entities: [{ length: quote.length, offset, type: "blockquote" }],
		keyboard,
		text: `${args.firstLine}\n\n${quote}`,
	};
}

export function firstLineOf(outreach: Doc<"outreach">): string {
	return (
		outreach.variants?.telegram?.body ??
		(outreach.intent === "event_check_in"
			? outreach.content.body
			: nudgeFirstLine(outreach.tier ?? "standard"))
	);
}

const isCheckedIn = (value: string): value is keyof typeof CHECKED_IN =>
	Object.hasOwn(CHECKED_IN, value);

export function collapseText(card: Doc<"follow_up_cards"> | null): string {
	const response = card?.status === "resolved" ? card.userResponse : undefined;
	if (!(response && isCheckedIn(response))) {
		return CHECK_IN_CLOSED;
	}
	const answer = card?.anchorAnswer;
	return answer && !isCheckedIn(answer)
		? CHECKED_IN_ANCHORED
		: CHECKED_IN[response];
}

export const editValidator = v.object({
	chatId: v.string(),
	entities: v.optional(v.array(entityValidator)),
	keyboard: v.array(v.array(buttonValidator)),
	messageId: v.string(),
	text: v.string(),
	whileOpen: v.optional(v.id("outreach_deliveries")),
});
export type Edit = Infer<typeof editValidator>;

export const dueEdits = internalQuery({
	args: { edits: v.array(editValidator) },
	handler: async (ctx, { edits }) => {
		const due: Edit[] = [];
		for (const edit of edits) {
			if (!edit.whileOpen) {
				due.push(edit);
				continue;
			}
			const delivery = await ctx.db.get("outreach_deliveries", edit.whileOpen);
			if (!delivery?.checkInOpen) {
				continue;
			}
			if (delivery.revealedAt === undefined) {
				due.push(edit);
				continue;
			}
			const outreach = await ctx.db.get("outreach", delivery.outreachId);
			const card = await cardOfOutreach(ctx, outreach);
			if (outreach && card && isCardOpen(card)) {
				due.push(
					await revealEdit(ctx, {
						card,
						chatId: edit.chatId,
						deliveryId: delivery._id,
						messageId: edit.messageId,
						now: delivery.revealedAt,
						outreach,
					})
				);
			}
		}
		return due;
	},
	returns: v.array(editValidator),
});

const NOT_MODIFIED = /message is not modified/i;

/**
 * "Message is not modified" is success; a 403 (blocked, or the chat is gone)
 * is left alone; a 429 waits Telegram's `retry_after`.
 */
export async function editMessages(
	ctx: ActionCtx,
	planned: readonly Edit[]
): Promise<void> {
	const edits = planned.some((e) => e.whileOpen)
		? await ctx.runQuery(internal.outreach.telegram.checkIn.dueEdits, {
				edits: [...planned],
			})
		: planned;
	for (const [index, edit] of edits.entries()) {
		try {
			await botApi.editMessageText({
				chat_id: edit.chatId,
				message_id: Number(edit.messageId),
				reply_markup: { inline_keyboard: edit.keyboard },
				text: edit.text,
				...(edit.entities && { entities: edit.entities }),
			});
		} catch (error) {
			if (!(error instanceof TelegramApiError)) {
				console.error("Telegram edit failed", error);
				continue;
			}
			if (error.errorCode === TOO_MANY_REQUESTS) {
				await ctx.scheduler.runAfter(
					(error.retryAfter ?? 1) * SECOND_MS,
					internal.outreach.telegram.checkIn.edit,
					{ edits: edits.slice(index) }
				);
				return;
			}
			const settled =
				error.errorCode === FORBIDDEN ||
				NOT_MODIFIED.test(error.description ?? "");
			if (!settled) {
				console.error(`Telegram edit failed (${error.errorCode})`);
			}
		}
	}
}

export const edit = internalAction({
	args: { edits: v.array(editValidator) },
	handler: async (ctx, { edits }) => {
		await editMessages(ctx, edits);
		return null;
	},
	returns: v.null(),
});

export async function cardOfOutreach(
	ctx: QueryCtx,
	outreach: Doc<"outreach"> | null
): Promise<Doc<"follow_up_cards"> | null> {
	return outreach?.followUpId
		? await ctx.db.get("follow_up_cards", outreach.followUpId)
		: null;
}

export async function cardOf(
	ctx: QueryCtx,
	delivery: Doc<"outreach_deliveries">
): Promise<Doc<"follow_up_cards"> | null> {
	return await cardOfOutreach(
		ctx,
		await ctx.db.get("outreach", delivery.outreachId)
	);
}

async function markCollapsed(
	ctx: MutationCtx,
	deliveryId: Id<"outreach_deliveries">
): Promise<void> {
	await ctx.db.patch("outreach_deliveries", deliveryId, {
		checkInOpen: undefined,
		collapsedAt: Date.now(),
	});
}

export function collapseEdit(
	delivery: Doc<"outreach_deliveries">,
	card: Doc<"follow_up_cards"> | null
): Edit | null {
	if (!(delivery.providerChatId && delivery.providerMessageId)) {
		return null;
	}
	return {
		chatId: delivery.providerChatId,
		keyboard: [],
		messageId: delivery.providerMessageId,
		text: collapseText(card),
	};
}

export async function collapse(
	ctx: MutationCtx,
	deliveries: readonly Doc<"outreach_deliveries">[]
): Promise<void> {
	const edits: Edit[] = [];
	for (const delivery of deliveries) {
		await markCollapsed(ctx, delivery._id);
		const collapsed = collapseEdit(delivery, await cardOf(ctx, delivery));
		if (collapsed) {
			edits.push(collapsed);
		}
	}
	if (edits.length > 0) {
		await ctx.scheduler.runAfter(0, internal.outreach.telegram.checkIn.edit, {
			edits,
		});
	}
}

export async function retire(
	ctx: MutationCtx,
	deliveries: readonly Doc<"outreach_deliveries">[]
): Promise<void> {
	for (const delivery of deliveries) {
		await markCollapsed(ctx, delivery._id);
	}
}

export async function collapseCard(
	ctx: MutationCtx,
	cardId: Id<"follow_up_cards">
): Promise<void> {
	const nudges = await ctx.db
		.query("outreach")
		.withIndex("by_follow_up", (q) => q.eq("followUpId", cardId))
		.take(MAX_NUDGES_PER_CARD);
	const open: Doc<"outreach_deliveries">[] = [];
	for (const nudge of nudges) {
		const deliveries = await ctx.db
			.query("outreach_deliveries")
			.withIndex("by_outreach", (q) => q.eq("outreachId", nudge._id))
			.take(MAX_DELIVERIES_PER_NUDGE);
		open.push(...deliveries.filter((d) => d.checkInOpen));
	}
	await collapse(ctx, open);
}

export async function openCheckInsOf(
	ctx: QueryCtx,
	chatId: string
): Promise<Doc<"outreach_deliveries">[]> {
	return await ctx.db
		.query("outreach_deliveries")
		.withIndex("by_chat_check_in", (q) =>
			q.eq("providerChatId", chatId).eq("checkInOpen", true)
		)
		.take(MAX_OPEN_PER_CHAT);
}

export async function collapseChat(
	ctx: MutationCtx,
	chatId: string
): Promise<void> {
	await collapse(ctx, await openCheckInsOf(ctx, chatId));
}

export interface TapReply {
	answered?: { cardId: Id<"follow_up_cards">; response: AnswerAction };
	edits: Edit[];
	toast?: string;
}

export const NO_REPLY: TapReply = { edits: [] };

export interface TapTarget {
	chatId: string;
	deliveryId: string;
	profileId: Id<"emotional_profiles">;
}

export interface TappedCheckIn {
	card: Doc<"follow_up_cards"> | null;
	delivery: Doc<"outreach_deliveries"> & { providerMessageId: string };
	outreach: Doc<"outreach">;
}

export async function tappedCheckIn(
	ctx: QueryCtx,
	args: TapTarget
): Promise<TappedCheckIn | null> {
	const deliveryId = ctx.db.normalizeId("outreach_deliveries", args.deliveryId);
	const delivery = deliveryId
		? await ctx.db.get("outreach_deliveries", deliveryId)
		: null;
	const providerMessageId = delivery?.providerMessageId;
	if (
		!(
			delivery &&
			providerMessageId &&
			delivery.channel === "telegram" &&
			delivery.providerChatId === args.chatId
		)
	) {
		return null;
	}
	const outreach = await ctx.db.get("outreach", delivery.outreachId);
	if (
		!isCheckInOutreach(outreach) ||
		outreach?.emotionalProfileId !== args.profileId
	) {
		return null;
	}
	return {
		card: await cardOfOutreach(ctx, outreach),
		delivery: { ...delivery, providerMessageId },
		outreach,
	};
}

export const isLiveCheckIn = (
	tapped: TappedCheckIn
): tapped is TappedCheckIn & { card: Doc<"follow_up_cards"> } =>
	tapped.delivery.checkInOpen === true && isCardOpen(tapped.card);

export async function refuseTap(
	ctx: MutationCtx,
	{ card, delivery }: TappedCheckIn,
	toast: string
): Promise<TapReply> {
	if (delivery.checkInOpen) {
		await markCollapsed(ctx, delivery._id);
	}
	const collapsed = collapseEdit(delivery, card);
	return { edits: collapsed ? [collapsed] : [], toast };
}

export async function reveal(
	ctx: MutationCtx,
	args: TapTarget
): Promise<TapReply> {
	const tapped = await tappedCheckIn(ctx, args);
	if (!tapped) {
		return NO_REPLY;
	}
	const { delivery, outreach } = tapped;
	if (!isLiveCheckIn(tapped)) {
		return await refuseTap(ctx, tapped, CHECK_IN_CLOSED_TOAST);
	}
	const { card } = tapped;
	if (delivery.revealedAt !== undefined) {
		return NO_REPLY;
	}
	const now = Date.now();
	await ctx.db.patch("outreach_deliveries", delivery._id, {
		revealedAt: now,
	});
	return {
		edits: [
			await revealEdit(ctx, {
				card,
				chatId: args.chatId,
				deliveryId: delivery._id,
				messageId: delivery.providerMessageId,
				now,
				outreach,
			}),
		],
	};
}

async function revealEdit(
	ctx: QueryCtx,
	args: {
		card: Doc<"follow_up_cards">;
		chatId: string;
		deliveryId: Id<"outreach_deliveries">;
		messageId: string;
		now: number;
		outreach: Doc<"outreach">;
	}
): Promise<Edit> {
	const { card, now, outreach } = args;
	const tier = tierOf(outreach, card);
	const anchor = await revealedAnchor(ctx, card, tier, now);
	const message = checkInMessage({
		cardText: await heldCardText(ctx, card, now),
		deliveryId: args.deliveryId,
		escalationDerived: card.escalationDerived,
		eventCheckIn: eventCheckInButtons(outreach, card),
		firstLine: firstLineOf(outreach),
		tier,
		...(anchor && { anchor }),
	});
	return {
		chatId: args.chatId,
		keyboard: message.keyboard,
		messageId: args.messageId,
		text: message.text,
		whileOpen: args.deliveryId,
		...(message.entities && { entities: message.entities }),
	};
}

/**
 * "Don't check in about this" (#1249): the moment is declined and the
 * message closes on it, whether or not its card still waits.
 */
export async function declineTap(
	ctx: MutationCtx,
	args: TapTarget
): Promise<TapReply> {
	const tapped = await tappedCheckIn(ctx, args);
	if (tapped?.card?.checkInKind !== "moment") {
		return NO_REPLY;
	}
	const { card, delivery } = tapped;
	await markCollapsed(ctx, delivery._id);
	const outcome = await declineCore(ctx, {
		cardId: card._id,
		profileId: args.profileId,
		source: "telegram",
	});
	return {
		edits: [
			{
				chatId: args.chatId,
				keyboard: [],
				messageId: delivery.providerMessageId,
				text:
					outcome === "declined"
						? MOMENT_DECLINED
						: collapseText(await cardOfOutreach(ctx, tapped.outreach)),
			},
		],
	};
}
