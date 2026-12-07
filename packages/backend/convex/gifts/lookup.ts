/**
 * The public gift lookup (#1037): what xolaceinc.com's gift page shows for
 * a gift link (`/gift/<code>`) to someone who may not have the app or be
 * signed in. What the gift gives, the name and note its giver signed it
 * with, and whether it can still be claimed. Never an account, the store
 * transaction or a timestamp: the returns validator is the allow-list.
 */
import { v } from "convex/values";
import { internal } from "../_generated/api";
import { httpAction, internalMutation } from "../_generated/server";
import { rateLimiter } from "../lib/rateLimits";
import { ERROR_CODES } from "../lib/shared";
import { giftByCode, giftViewValidator, viewOf } from "./claim";

export const GIFT_LOOKUP_PATH = "/gifts/lookup";

const NOT_FOUND = "not_found";

const NOT_FOUND_ANSWER = { error: NOT_FOUND, ok: false } as const;

/** The HTTP status for each refusal. */
const HTTP_STATUS = {
	[ERROR_CODES.rateLimited]: 429,
	[NOT_FOUND]: 404,
} as const;

const giftPageValidator = v.object({
	...giftViewValidator.fields,
	claimable: v.boolean(),
});

/**
 * The gift with this code as its page shows it, `not_found` for any miss
 * (unknown, malformed or empty alike), or `rate_limited`. A mutation so
 * each look counts in the shared bucket before the code is read: a refusal
 * says nothing about the code. Refusals are returned, not thrown, so the
 * count isn't rolled back.
 */
export const byCode = internalMutation({
	args: { code: v.string() },
	handler: async (ctx, { code }) => {
		if (!(await rateLimiter.limit(ctx, "giftLookup")).ok) {
			return { error: ERROR_CODES.rateLimited, ok: false as const };
		}
		const gift = await giftByCode(ctx, code);
		if (!gift) {
			return NOT_FOUND_ANSWER;
		}
		return {
			gift: { ...viewOf(gift), claimable: gift.status === "unclaimed" },
			ok: true as const,
		};
	},
	returns: v.union(
		v.object({ gift: giftPageValidator, ok: v.literal(true) }),
		v.object({
			error: v.union(v.literal(NOT_FOUND), v.literal(ERROR_CODES.rateLimited)),
			ok: v.literal(false),
		})
	),
});

const json = (body: unknown, status: number) =>
	new Response(JSON.stringify(body), {
		headers: {
			"Cache-Control": "no-store",
			"Content-Type": "application/json",
		},
		status,
	});

/** The `code` in a JSON body, or "" (a miss like any other). */
async function codeIn(request: Request) {
	try {
		const body: unknown = await request.json();
		return typeof body === "object" &&
			body !== null &&
			"code" in body &&
			typeof body.code === "string"
			? body.code
			: "";
	} catch {
		return "";
	}
}

/**
 * `POST /gifts/lookup` with `{ "code": "K7QX-29PM" }`: 200 the gift, 404
 * `not_found` (any miss, a bad body too), 429 `rate_limited`. Never
 * cached: whether it can be claimed changes.
 */
export const giftLookup = httpAction(async (ctx, request) => {
	const found = await ctx.runMutation(internal.gifts.lookup.byCode, {
		code: await codeIn(request),
	});
	return found.ok
		? json(found.gift, 200)
		: json({ error: found.error }, HTTP_STATUS[found.error]);
});
