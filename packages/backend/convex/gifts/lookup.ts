import { v } from "convex/values";
import { internal } from "../_generated/api";
import { httpAction, internalMutation } from "../_generated/server";
import { rateLimiter } from "../lib/rateLimits";
import { ERROR_CODES } from "../lib/shared";
import { json, webCaller } from "../lib/webCaller";
import { giftByCode, giftViewValidator, viewOf } from "./claim";

export const GIFT_LOOKUP_PATH = "/gifts/lookup";

const NOT_FOUND = "not_found";

const NOT_FOUND_ANSWER = { error: NOT_FOUND, ok: false } as const;

const HTTP_STATUS = {
	[ERROR_CODES.rateLimited]: 429,
	[NOT_FOUND]: 404,
} as const;

const giftPageValidator = v.object({
	...giftViewValidator.fields,
	claimable: v.boolean(),
});

/** Refusals are returned, not thrown, so the count isn't rolled back. */
export const byCode = internalMutation({
	args: { code: v.string(), visitor: v.string() },
	handler: async (ctx, { code, visitor }) => {
		const limited = { error: ERROR_CODES.rateLimited, ok: false as const };
		if (
			!(await rateLimiter.limit(ctx, "giftLookupVisitor", { key: visitor })).ok
		) {
			return limited;
		}
		if (!(await rateLimiter.limit(ctx, "giftLookup")).ok) {
			return limited;
		}
		const gift = await giftByCode(ctx, code);
		if (!gift) {
			return NOT_FOUND_ANSWER;
		}
		const claimable =
			gift.status === "unclaimed" && gift.claimerProfileId === undefined;
		return {
			gift: { ...viewOf(gift), claimable },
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
 * `POST /gifts/lookup` with `{ "code": "K7QX-29PM" }`, from the website's
 * server, with `Authorization: Bearer <GIFT_LOOKUP_SECRET>` and the
 * visitor's address in `X-Visitor-Ip` (calls without it share one bucket).
 * 200 the gift, 404 `not_found` (any miss, a bad body too), 429
 * `rate_limited`, 401 without the secret (or with none set here), counting
 * nothing. Never cached: whether it can be claimed changes.
 */
export const giftLookup = httpAction(async (ctx, request) => {
	const caller = await webCaller(request, process.env.GIFT_LOOKUP_SECRET);
	if (!caller.ok) {
		return caller.refusal;
	}
	const found = await ctx.runMutation(internal.gifts.lookup.byCode, {
		code: await codeIn(request),
		visitor: caller.visitor,
	});
	return found.ok
		? json(found.gift, 200)
		: json({ error: found.error }, HTTP_STATUS[found.error]);
});
