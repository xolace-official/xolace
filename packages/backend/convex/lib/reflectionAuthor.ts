import type { Doc, Id } from "../_generated/dataModel";
import { hmacHex } from "./hmac";

const KEY_ENV = "REFLECTION_AUTHOR_KEY";

type Reflection = Doc<"reflections">;

export type ClientReflection = Omit<Reflection, "authorTag" | "mayBeLine">;

function authorKey(): string | null {
	return process.env[KEY_ENV] || null;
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
	const { authorTag: _authorTag, mayBeLine: _mayBeLine, ...rest } = r;
	return rest;
}
