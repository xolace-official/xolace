import { ConvexError } from "convex/values";

const MD_IMAGE = /!\[([^\]]*)\](?:\(\s*<?([^)\s>]+)|\[([^\]]*)\])/g;

export function assertImageAlts(
	slug: string,
	markdown: string,
	decorative: readonly string[] = []
) {
	for (const [, alt, src, ref] of markdown.matchAll(MD_IMAGE)) {
		const target = src ?? ref;
		if (alt.trim() || decorative.includes(target)) {
			continue;
		}
		throw new ConvexError(
			`library entry "${slug}": image "${target}" has no alt text — write one, or list it in decorativeImages`
		);
	}
}
