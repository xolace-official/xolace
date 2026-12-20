import { v } from "convex/values";
import { internal } from "../_generated/api";
import { httpAction, internalMutation } from "../_generated/server";
import { rateLimiter } from "../lib/rateLimits";
import { ERROR_CODES } from "../lib/shared";
import { timingSafeEqual } from "../lib/timingSafeEqual";
import { giftByCode, giftViewValidator, viewOf } from "./claim";

const LEADING_ZEROS = /^0+(?=.)/;

export const GIFT_LOOKUP_PATH = "/gifts/lookup";

export const VISITOR_HEADER = "X-Visitor-Ip";

const UNAUTHORIZED = 401;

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

const json = (body: unknown, status: number) =>
	new Response(JSON.stringify(body), {
		headers: {
			"Cache-Control": "no-store",
			"Content-Type": "application/json",
		},
		status,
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

const IPV6_GROUPS = 8;
/** An IPv6 /64: the groups one home network or phone is handed. */
const IPV6_NETWORK_GROUPS = 4;

/** The groups of an IPv4-mapped IPv6 address before the IPv4 part: `::ffff:`. */
const MAPPED_PREFIX = ["0", "0", "0", "0", "0", "ffff"];
const BYTE = 256;

function dottedOf(high: string, low: string) {
	const words = [Number.parseInt(high, 16), Number.parseInt(low, 16)];
	return words.flatMap((w) => [Math.floor(w / BYTE), w % BYTE]).join(".");
}

function visitorOf(address: string) {
	const a = address.trim().toLowerCase();
	if (!a.includes(":") || a.includes(".")) {
		return a.split(":").find((part) => part.includes(".")) ?? a;
	}
	const [head = "", tail] = a.split("::");
	const left = head ? head.split(":") : [];
	const right = tail ? tail.split(":") : [];
	const zeros = Array.from(
		{ length: Math.max(0, IPV6_GROUPS - left.length - right.length) },
		() => "0"
	);
	const groups = (
		tail === undefined ? left : [...left, ...zeros, ...right]
	).map((g) => g.replace(LEADING_ZEROS, ""));
	const [high = "0", low = "0"] = groups.slice(MAPPED_PREFIX.length);
	if (MAPPED_PREFIX.every((g, i) => groups[i] === g)) {
		return dottedOf(high, low);
	}
	return `${groups
		.slice(0, IPV6_NETWORK_GROUPS)
		.map((g) => g.replace(LEADING_ZEROS, ""))
		.join(":")}::/64`;
}

async function hmacHex(key: string, value: string) {
	const encoder = new TextEncoder();
	const cryptoKey = await crypto.subtle.importKey(
		"raw",
		encoder.encode(key),
		{ hash: "SHA-256", name: "HMAC" },
		false,
		["sign"]
	);
	const mac = await crypto.subtle.sign(
		"HMAC",
		cryptoKey,
		encoder.encode(value)
	);
	return Array.from(new Uint8Array(mac), (b) =>
		b.toString(16).padStart(2, "0")
	).join("");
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
	const secret = process.env.GIFT_LOOKUP_SECRET;
	const auth = request.headers.get("Authorization") ?? "";
	if (
		!(
			secret &&
			timingSafeEqual(
				await hmacHex(secret, auth),
				await hmacHex(secret, `Bearer ${secret}`)
			)
		)
	) {
		return new Response(null, { status: UNAUTHORIZED });
	}
	const visitor = await hmacHex(
		secret,
		`visitor:${visitorOf(request.headers.get(VISITOR_HEADER) ?? "")}`
	);
	const found = await ctx.runMutation(internal.gifts.lookup.byCode, {
		code: await codeIn(request),
		visitor,
	});
	return found.ok
		? json(found.gift, 200)
		: json({ error: found.error }, HTTP_STATUS[found.error]);
});
