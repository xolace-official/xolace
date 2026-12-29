import { signInsOf } from "../../integrations/clerk";
import { clerkUserIdOf } from "../../jobs/clerkUserDeletion";
import { hmacHex } from "../../lib/hmac";

/**
 * The codes that a ban is remembered by once its account is gone (`banRecord.ts`): one for each
 * verified email address, and one for each Google and Apple account number. The address is only
 * made small, never folded further: two that differ by a dot can be two people. An unverified one
 * is left out, since anybody can type in someone else's.
 *
 * The key is what makes a code useless to whoever reads the table: an address is easily guessed,
 * and without the key a guess can't be tried. A new key makes other codes of the same sign-ins, so
 * the records made with the old one match nobody. It must never change.
 */
const KEY_ENV = "CHAT_BAN_RECORD_KEY";
/** A shorter one could be guessed, and every address with it. */
const KEY_MIN_CHARS = 32;

export type Codes =
	/** Clerk didn't answer: ask again. */
	| { kind: "later" }
	/** Clerk has no such user. */
	| { kind: "missing" }
	/** There is nobody to ask about, or nothing to make a code with. Logged. */
	| { kind: "never" }
	| { codes: string[]; kind: "read" };

/** Whose they are is said by our own id alone, in the logs too. */
export async function codesOf({
	tokenIdentifier,
	userId,
}: {
	tokenIdentifier: string;
	userId: string;
}): Promise<Codes> {
	const never = (why: string): Codes => {
		console.error(`[ban record] can't tell who ${userId} is: ${why}`);
		return { kind: "never" };
	};
	const key = process.env[KEY_ENV];
	if (!key) {
		return never(`${KEY_ENV} is not set`);
	}
	if (key.length < KEY_MIN_CHARS) {
		return never(`${KEY_ENV} has fewer than ${KEY_MIN_CHARS} characters`);
	}
	const clerkUserId = clerkUserIdOf(tokenIdentifier);
	if (!clerkUserId) {
		return never("they don't sign in with Clerk");
	}
	const signIns = await signInsOf(clerkUserId);
	if (signIns.kind !== "found") {
		return { kind: signIns.kind === "missing" ? "missing" : "later" };
	}
	const said = [
		...signIns.emails.map((one) => `email:${one.trim().toLowerCase()}`),
		...signIns.accounts.map(({ id, provider }) => `${provider}:${id}`),
	];
	if (said.length === 0) {
		console.error(
			`[ban record] no way that ${userId} signs in is one we can tell them by`
		);
	}
	const codes = await Promise.all(
		[...new Set(said)].map((one) => hmacHex(key, one))
	);
	return { codes, kind: "read" };
}
