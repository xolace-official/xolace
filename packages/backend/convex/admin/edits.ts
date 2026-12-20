import type { UserIdentity } from "convex/server";
import { ConvexError } from "convex/values";

export const ADMIN_LIST_LIMIT = 2000;

export const adminStamp = (identity: UserIdentity) => ({
	editedBy: identity.subject,
	sha256: undefined,
	updatedAt: Date.now(),
});

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function assertSlug(slug: string) {
	if (!SLUG.test(slug)) {
		throw new ConvexError(
			`"${slug}" is not a valid slug: use lowercase letters, digits and hyphens`
		);
	}
}

export const notFound = (what: string, slug: string) =>
	new ConvexError(`${what} "${slug}" not found`);
