import { vi } from "vitest";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { makeIdentity, type SeededUser } from "./harness.helpers";

/** What Clerk has of one person's sign-ins. */
export interface FakeSignIns {
	apple?: string;
	emails?: string[];
	google?: string;
	/** One that they were let in with, by what Clerk calls it. */
	other?: { id: string; provider: string };
	unverified?: { emails?: string[]; google?: string };
}

const verification = (isVerified: boolean) => ({
	status: isVerified ? "verified" : "unverified",
});
const emailOf = (address: string, isVerified: boolean) => ({
	email_address: address,
	id: `idn_${address}`,
	verification: verification(isVerified),
});
const accountOf = (provider: string, id: string, isVerified = true) => ({
	email_address: "",
	id: `eac_${id}`,
	object: provider === "oauth_google" ? "google_account" : "external_account",
	provider,
	provider_user_id: id,
	verification: verification(isVerified),
});

/** Clerk's server, for the one that `makeIdentity(n)` signs in as. Stubs `fetch` and the key. */
export function fakeClerk() {
	const people = new Map<string, FakeSignIns>();
	const calls: string[] = [];
	const state: { isDown: boolean } = { isDown: false };
	vi.stubEnv("CLERK_SECRET_KEY", "sk_test_fake");
	vi.stubGlobal("fetch", (url: string, init?: { method?: string }) => {
		const id = decodeURIComponent(url.slice(url.lastIndexOf("/") + 1));
		const method = init?.method ?? "GET";
		calls.push(`${method} ${id}`);
		if (state.isDown) {
			return Promise.resolve(new Response(null, { status: 503 }));
		}
		const one = people.get(id);
		if (!one) {
			return Promise.resolve(new Response(null, { status: 404 }));
		}
		if (method === "DELETE") {
			people.delete(id);
			return Promise.resolve(new Response("{}"));
		}
		return Promise.resolve(
			Response.json({
				email_addresses: [
					...(one.emails ?? []).map((address) => emailOf(address, true)),
					...(one.unverified?.emails ?? []).map((address) =>
						emailOf(address, false)
					),
				],
				external_accounts: [
					...(one.google ? [accountOf("oauth_google", one.google)] : []),
					...(one.apple ? [accountOf("oauth_apple", one.apple)] : []),
					...(one.other ? [accountOf(one.other.provider, one.other.id)] : []),
					...(one.unverified?.google
						? [accountOf("oauth_google", one.unverified.google, false)]
						: []),
				],
				id,
			})
		);
	});
	return {
		calls,
		forgets: (n: number) => people.delete(makeIdentity(n).subject),
		has: (n: number, signIns: FakeSignIns) =>
			people.set(makeIdentity(n).subject, signIns),
		state,
	};
}

/** Staff banned them, now unless told when. */
export const banned = (
	{ profileId, root }: SeededUser,
	at = Date.now(),
	reportId?: Id<"moderation_reports">
) =>
	root.run((ctx: MutationCtx) =>
		ctx.db.insert("moderation_restrictions", {
			by: "staff",
			byClerkUserId: "user_staff",
			createdAt: at,
			endsAt: Number.POSITIVE_INFINITY,
			kind: "ban",
			profileId,
			reportId,
		})
	);
