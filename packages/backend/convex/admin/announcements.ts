import {
	paginationOptsValidator,
	paginationResultValidator,
} from "convex/server";
import { ConvexError, type Infer, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import {
	addAnnouncement,
	announcementSentAs,
	announcementsPage,
} from "../chat/core/announcements";
import { textOf } from "../chat/core/timeline";
import { isLongerThan, requireShortKey } from "../chat/limits";
import { adminMutation, adminQuery } from "../lib/adminAuth";
import {
	ANNOUNCEMENT_LINKS_MAX,
	ANNOUNCEMENT_TITLE_MAX_CHARS,
	announcementLinkOf,
	CHAT_MESSAGE_MAX_CHARS,
	ERROR_CODES,
	hasVisibleText,
} from "../lib/shared";

/** What staff announce to everyone, in the one conversation nobody else writes in. */

const linkValidator = v.object({
	end: v.number(),
	start: v.number(),
	url: v.string(),
});
type Link = Infer<typeof linkValidator>;

const refuse = (code: string, message: string) =>
	new ConvexError({ code, message });

const linksIn = ({ parts }: Doc<"chat_items">): Link[] =>
	parts
		.flatMap(({ facets = [] }) => facets)
		.map(({ end, start, url = "" }) => ({ end, start, url }));

/** The newest first, with who wrote each. Nobody counts who read one. */
export const list = adminQuery({
	args: { paginationOpts: paginationOptsValidator },
	handler: async (ctx, { paginationOpts }) => {
		const result = await announcementsPage(ctx, paginationOpts);
		return {
			...result,
			page: result.page.map((item) => ({
				by:
					item.author.kind === "xolace"
						? item.author.staffClerkUserId
						: undefined,
				itemId: item._id,
				links: linksIn(item),
				publishedAt: item.createdAt,
				text: textOf(item),
				title: item.title,
			})),
		};
	},
	returns: paginationResultValidator(
		v.object({
			/** The Clerk id of the staff member, whom no camper is told of. */
			by: v.optional(v.string()),
			itemId: v.id("chat_items"),
			links: v.array(linkValidator),
			publishedAt: v.number(),
			text: v.string(),
			title: v.optional(v.string()),
		})
	),
});

function requireWords(text: string, title: string | undefined): void {
	if (!hasVisibleText(text)) {
		throw refuse(ERROR_CODES.chatEmpty, "There's nothing in the text.");
	}
	if (title !== undefined && !hasVisibleText(title)) {
		throw refuse(ERROR_CODES.chatEmpty, "There's nothing in the title.");
	}
	if (title && isLongerThan(ANNOUNCEMENT_TITLE_MAX_CHARS, title)) {
		throw refuse("title_too_long", "The title is too long.");
	}
	if (isLongerThan(CHAT_MESSAGE_MAX_CHARS, text)) {
		throw refuse(ERROR_CODES.chatTooLong, "The text is too long.");
	}
}

const characters = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** In the order they stand. Each is on whole characters that show, and only its own. */
function requireLinks(text: string, given: Link[]): Link[] {
	if (given.length > ANNOUNCEMENT_LINKS_MAX) {
		throw refuse(
			"link_refused",
			`An announcement can have ${ANNOUNCEMENT_LINKS_MAX} links at most.`
		);
	}
	const edges = new Set([text.length]);
	for (const { index } of given.length ? characters.segment(text) : []) {
		edges.add(index);
	}
	const links = given
		.map(({ end, start, url }) => ({ end, start, url }))
		.sort((a, b) => a.start - b.start);
	let last = 0;
	for (const { end, start, url } of links) {
		if (!announcementLinkOf(url)) {
			throw refuse(
				"link_refused",
				"A link can only go to an https or mailto address, or a screen in Xolace."
			);
		}
		const isOnWords =
			start >= last &&
			edges.has(start) &&
			edges.has(end) &&
			hasVisibleText(text.slice(start, end));
		if (!isOnWords) {
			throw refuse("link_refused", "A link isn't on words of its own.");
		}
		last = end;
	}
	return links;
}

/**
 * Announces it to everyone at once. Staff write it, so nothing checks it first (ADR 0017 is for
 * what campers write). Sent again under the same key, as by a double click, it is there once.
 */
export const publish = adminMutation({
	args: {
		clientId: v.string(),
		facets: v.optional(v.array(linkValidator)),
		text: v.string(),
		title: v.optional(v.string()),
	},
	handler: async (ctx, { clientId, facets: given = [], text, title }) => {
		requireShortKey(clientId);
		requireWords(text, title);
		const links = requireLinks(text, given);
		const sent = await announcementSentAs(ctx, clientId);
		if (sent) {
			const isAsSent =
				textOf(sent) === text &&
				sent.title === title &&
				JSON.stringify(linksIn(sent)) === JSON.stringify(links);
			if (!isAsSent) {
				throw refuse(
					ERROR_CODES.chatIdempotencyConflict,
					"Something else was already published with this key."
				);
			}
			return { itemId: sent._id };
		}
		const now = Date.now();
		const staffClerkUserId = ctx.identity.subject;
		const facets = links.map((link) => ({ ...link, style: "link" }));
		const itemId = await addAnnouncement(ctx, {
			clientId,
			now,
			parts: [{ text, type: "text", ...(facets.length && { facets }) }],
			staffClerkUserId,
			title,
		});
		await ctx.db.insert("admin_audit_log", {
			action: "announcement_published",
			adminClerkUserId: staffClerkUserId,
			announcementId: itemId,
			at: now,
		});
		return { itemId };
	},
	returns: v.object({ itemId: v.id("chat_items") }),
});
