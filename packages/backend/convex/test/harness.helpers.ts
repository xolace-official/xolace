/**
 * **The `.helpers.ts` suffix is load-bearing.** Convex's bundler skips any file
 * in `convex/` whose basename holds more than one dot — the same rule that
 * keeps `*.test.ts` out of a deploy. A single-dot `harness.ts` gets pushed as a
 * function module and breaks `convex codegen`/`deploy` on the Vite-only
 * `import.meta.glob` below. Any new test-support file in here needs a second
 * dot too.
 */
import { register as registerCredits } from "@clipin/convex-credits/test";
import { convexTest, type TestConvex } from "convex-test";
import { api } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import schema from "../schema";

const modules = import.meta.glob("../**/*.ts");

export const TEST_ISSUER = "https://test.clerk.accounts.dev";

export const makeIdentity = (n = 1) => ({
	issuer: TEST_ISSUER,
	subject: `user_test_${n}`,
});

/** With `documentsRead`, a function that reads more than that fails, as at Convex's own limit. */
/** `limits`: what one transaction may do, and with `{}` what Convex allows. None unless given. */
export function asUnauthed(limits?: {
	documentsRead?: number;
}): TestConvex<typeof schema> {
	const t = convexTest({ modules, schema, transactionLimits: limits });
	registerCredits(t);
	return t;
}

export function asUser(n = 1, root = asUnauthed()) {
	return root.withIdentity(makeIdentity(n));
}

export function asAdmin(n = 1, root = asUnauthed()) {
	return root.withIdentity({ ...makeIdentity(n), role: "admin" });
}

export interface SeededUser {
	profileId: Id<"emotional_profiles">;
	root: TestConvex<typeof schema>;
	t: ReturnType<TestConvex<typeof schema>["withIdentity"]>;
	userId: Id<"users">;
}

export async function asNewUser(
	n = 1,
	root = asUnauthed()
): Promise<SeededUser> {
	const t = root.withIdentity(makeIdentity(n));
	const userId = await t.mutation(api.users.getOrCreate, {
		authProvider: "google",
	});
	const profileId = await root.run(async (ctx) => {
		const user = await ctx.db.get("users", userId);
		if (!user) {
			throw new Error("getOrCreate returned an id with no user row");
		}
		return user.emotionalProfileId;
	});
	return { profileId, root, t, userId };
}

export async function asUserWithStatus(
	status: Doc<"users">["accountStatus"],
	n = 1,
	root = asUnauthed()
): Promise<SeededUser> {
	const seeded = await asNewUser(n, root);
	await seeded.root.run((ctx) =>
		ctx.db.patch("users", seeded.userId, { accountStatus: status })
	);
	return seeded;
}
