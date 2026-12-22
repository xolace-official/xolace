import { z } from "zod";

import { ENV } from "@/env";

/**
 * A kit's page as the backend publishes it (`packages/backend/convex/kits/webPage.ts`,
 * whose `returns` is the allow-list). Server-side only. An item kind, credit or
 * action this build doesn't know draws as a plain item or no maker line.
 */
const creditSchema = z.discriminatedUnion("kind", [
	z.object({
		campus: z.string().optional(),
		firstName: z.string(),
		kind: z.literal("person"),
	}),
	z.object({ kind: z.literal("partner"), name: z.string() }),
	z.object({ kind: z.literal("team") }),
	z.object({ kind: z.literal("former") }),
]);

const makerSchema = z.object({
	credit: creditSchema.optional().catch(undefined),
	type: z.string(),
});

const itemSchema = z.object({
	action: z
		.discriminatedUnion("kind", [
			z.object({ kind: z.literal("timer"), minutes: z.number() }),
			z.object({ kind: z.literal("reach_out"), slot: z.string() }),
		])
		.optional()
		.catch(undefined),
	howToTell: z.string(),
	kind: z.string(),
	name: z.string(),
	note: z.string().optional(),
	steps: z.array(z.string()),
	unavailable: z.literal(true).optional(),
	whenToUse: z.string(),
});

const kitSchema = z.object({
	coverKey: z.string(),
	forWhen: z.string(),
	items: z.array(itemSchema),
	maker: makerSchema,
	name: z.string(),
	needs: z.array(z.string()),
	remixOf: z
		.object({
			original: z.object({ maker: makerSchema, name: z.string() }).optional(),
		})
		.optional(),
});

const pageSchema = z.discriminatedUnion("kind", [
	z.object({ kind: z.literal("closed") }),
	z.object({ kind: z.literal("link_only") }),
	z.object({ kind: z.literal("shelf"), kit: kitSchema }),
]);

export type PublicKitPage = z.infer<typeof pageSchema>;
export type PublicKit = z.infer<typeof kitSchema>;
export type PublicKitItem = z.infer<typeof itemSchema>;
export type PublicKitMaker = z.infer<typeof makerSchema>;

/** The app reads the same ids (`kit-link-model.ts`). */
const SHARE_ID = /^[a-z0-9]{20,64}$/;

const CONVEX_CLOUD = /\.convex\.cloud\/?$/;

/** Convex serves a deployment's HTTP routes beside its functions, on `.convex.site`. */
const siteUrl = () =>
	ENV.NEXT_PUBLIC_CONVEX_URL.replace(CONVEX_CLOUD, ".convex.site");

/**
 * What a share link opens. Read on every view, never from Next's data cache,
 * which would show a kit once more after it's stopped or taken down, however
 * long ago. Errors carry no share id: they reach the server's log.
 */
export async function readKitPage(shareId: string): Promise<PublicKitPage> {
	if (!SHARE_ID.test(shareId)) {
		return { kind: "closed" };
	}
	const response = await fetch(`${siteUrl()}/kits/page?id=${shareId}`, {
		cache: "no-store",
	});
	if (!response.ok) {
		throw new Error(`The kit page read answered ${response.status}`);
	}
	const page = pageSchema.safeParse(await response.json());
	if (!page.success) {
		throw new Error(
			"The kit page read answered in a shape this build can't draw"
		);
	}
	return page.data;
}
