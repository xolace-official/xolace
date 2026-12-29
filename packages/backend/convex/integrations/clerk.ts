/**
 * Clerk Backend API — plain fetch, so it runs in Convex's default runtime (no
 * "use node", no Clerk server SDK). Needs CLERK_SECRET_KEY in the deployment env.
 */

const BASE_URL = "https://api.clerk.com/v1";

export const CLERK_TIMEOUT_MS = 10 * 1000;

export async function deleteClerkUser(clerkUserId: string): Promise<boolean> {
	const secret = process.env.CLERK_SECRET_KEY;
	if (!secret) {
		console.error("[clerk] delete user: CLERK_SECRET_KEY not set");
		return false;
	}
	try {
		const res = await fetch(
			`${BASE_URL}/users/${encodeURIComponent(clerkUserId)}`,
			{
				headers: { Authorization: `Bearer ${secret}` },
				method: "DELETE",
				signal: AbortSignal.timeout(CLERK_TIMEOUT_MS),
			}
		);
		if (res.ok || res.status === 404) {
			return true;
		}
		console.error("[clerk] delete user failed", res.status);
	} catch (err) {
		console.error("[clerk] delete user request failed", err);
	}
	return false;
}

const NOT_FOUND = 404;

export type PrimaryEmail =
	| { address: string; kind: "found" }
	| { kind: "missing" }
	| { kind: "failed"; status?: number };

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null;

function verifiedPrimary(user: unknown): string | null {
	if (!(isRecord(user) && Array.isArray(user.email_addresses))) {
		return null;
	}
	for (const entry of user.email_addresses) {
		if (
			isRecord(entry) &&
			entry.id === user.primary_email_address_id &&
			typeof entry.email_address === "string" &&
			isRecord(entry.verification) &&
			entry.verification.status === "verified"
		) {
			return entry.email_address;
		}
	}
	return null;
}

type ReadUser =
	| { body: unknown; kind: "found" }
	| { kind: "missing" }
	| { kind: "failed"; status?: number };

/** `what` is for the logs, which never say what Clerk answered. */
async function readUser(clerkUserId: string, what: string): Promise<ReadUser> {
	const secret = process.env.CLERK_SECRET_KEY;
	if (!secret) {
		console.error(`[clerk] ${what}: CLERK_SECRET_KEY not set`);
		return { kind: "failed" };
	}
	let res: Response;
	try {
		res = await fetch(`${BASE_URL}/users/${encodeURIComponent(clerkUserId)}`, {
			headers: { Authorization: `Bearer ${secret}` },
			signal: AbortSignal.timeout(CLERK_TIMEOUT_MS),
		});
	} catch (err) {
		console.error(`[clerk] ${what} request failed`, err);
		return { kind: "failed" };
	}
	if (res.status === NOT_FOUND) {
		return { kind: "missing" };
	}
	if (!res.ok) {
		console.error(`[clerk] ${what} failed`, res.status);
		return { kind: "failed", status: res.status };
	}
	try {
		return { body: await res.json(), kind: "found" };
	} catch {
		// The error can quote the body, which is all about them.
		console.error(`[clerk] ${what} body unreadable`);
		return { kind: "failed" };
	}
}

export async function primaryEmailOf(
	clerkUserId: string
): Promise<PrimaryEmail> {
	const user = await readUser(clerkUserId, "user email");
	if (user.kind !== "found") {
		return user;
	}
	const address = verifiedPrimary(user.body);
	return address === null ? { kind: "missing" } : { address, kind: "found" };
}

/** What someone can sign in with, as far as Clerk has seen that it is theirs. */
export type SignIns =
	| {
			accounts: { id: string; provider: "apple" | "google" }[];
			emails: string[];
			kind: "found";
	  }
	| { kind: "missing" }
	| { kind: "failed" };

const PROVIDERS = {
	apple: "apple",
	google: "google",
	oauth_apple: "apple",
	oauth_google: "google",
} as const;
const isProvider = (value: unknown): value is keyof typeof PROVIDERS =>
	typeof value === "string" && Object.hasOwn(PROVIDERS, value);

const verifiedIn = (list: unknown): Record<string, unknown>[] =>
	Array.isArray(list)
		? list.filter(
				(entry) =>
					isRecord(entry) &&
					isRecord(entry.verification) &&
					entry.verification.status === "verified"
			)
		: [];

export async function signInsOf(clerkUserId: string): Promise<SignIns> {
	const user = await readUser(clerkUserId, "user sign-ins");
	if (user.kind !== "found") {
		return { kind: user.kind };
	}
	if (!isRecord(user.body)) {
		return { kind: "failed" };
	}
	return {
		accounts: verifiedIn(user.body.external_accounts).flatMap(
			({ provider, provider_user_id: id }) => {
				if (isProvider(provider) && typeof id === "string" && id !== "") {
					return [{ id, provider: PROVIDERS[provider] }];
				}
				console.error(
					`[clerk] user sign-ins: can't use one from ${typeof provider === "string" ? provider : "a provider with no name"}`
				);
				return [];
			}
		),
		emails: verifiedIn(user.body.email_addresses).flatMap(
			({ email_address: address }) =>
				typeof address === "string" && address.trim() !== "" ? [address] : []
		),
		kind: "found",
	};
}
