import { timingSafeEqual } from "./timingSafeEqual";

/**
 * A call from the website's server, for someone who isn't signed in: it proves
 * itself with a secret both sides hold, and says whose visit it is so one
 * visitor can be limited without their address being kept.
 */

const LEADING_ZEROS = /^0+(?=.)/;

export const VISITOR_HEADER = "X-Visitor-Ip";

const UNAUTHORIZED = 401;

export const json = (body: unknown, status: number) =>
	new Response(JSON.stringify(body), {
		headers: {
			"Cache-Control": "no-store",
			"Content-Type": "application/json",
		},
		status,
	});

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
 * The visitor's key for a rate limit, or a bare 401 without the secret (or with
 * none set here). Calls without an address share one key.
 */
export async function webCaller(
	request: Request,
	secret: string | undefined
): Promise<{ ok: true; visitor: string } | { ok: false; refusal: Response }> {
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
		return {
			ok: false,
			refusal: new Response(null, { status: UNAUTHORIZED }),
		};
	}
	return {
		ok: true,
		visitor: await hmacHex(
			secret,
			`visitor:${visitorOf(request.headers.get(VISITOR_HEADER) ?? "")}`
		),
	};
}
