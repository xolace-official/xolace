import type { Doc, Id } from "../_generated/dataModel";

const KEY_ENV = "REFLECTION_AUTHOR_KEY";

type Reflection = Doc<"reflections">;

export type ClientReflection = Omit<Reflection, "authorTag">;

function authorKey(): string | null {
	return process.env[KEY_ENV] || null;
}

async function hmacHex(key: string, message: string): Promise<string> {
	const encoder = new TextEncoder();
	const cryptoKey = await crypto.subtle.importKey(
		"raw",
		encoder.encode(key),
		{ hash: "SHA-256", name: "HMAC" },
		false,
		["sign"]
	);
	const signature = await crypto.subtle.sign(
		"HMAC",
		cryptoKey,
		encoder.encode(message)
	);
	return Array.from(new Uint8Array(signature), (b) =>
		b.toString(16).padStart(2, "0")
	).join("");
}

export type NotOwn = (r: Reflection) => boolean;

export async function authorTagFor(
	profileId: Id<"emotional_profiles">
): Promise<string | null> {
	const key = authorKey();
	return key ? await hmacHex(key, profileId) : null;
}

export async function notContributedBy(
	profileId: Id<"emotional_profiles">
): Promise<NotOwn> {
	const tag = await authorTagFor(profileId);
	if (!tag) {
		console.error(
			`${KEY_ENV} is not set: peer reflections are not excluding the viewer's own`
		);
		return () => true;
	}
	return (r) => r.authorTag !== tag;
}

export function toClientReflection(r: Reflection): ClientReflection {
	const { authorTag: _authorTag, ...rest } = r;
	return rest;
}
