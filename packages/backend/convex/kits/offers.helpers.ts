import { vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { SeededUser } from "../test/harness.helpers";

/** A team kit on someone's shelf, for the tests of offers made from it. */

export const plain = (name: string, whenToUse: string) => ({
	howToTell: "You feel steadier",
	kind: "plain" as const,
	name,
	steps: ["Go"],
	whenToUse,
});
export const FIRST = plain("Ten minutes away", "When revision stops going in");
export const FILLER = [
	plain("Cold water", "When panic spikes in the hall"),
	plain("Three slow breaths", "Before you walk in"),
];

export type SeedItem = Parameters<typeof seedArgs>[0][number];
const seedArgs = (
	items: (typeof internal.kits.seed.seedTeamKit)["_args"]["items"]
) => items;

/** The kit seeded and added. */
export async function install(
	u: SeededUser,
	items: SeedItem[] = [FIRST, ...FILLER],
	name = "Exam night, sorted"
) {
	const kitId = await u.root.mutation(internal.kits.seed.seedTeamKit, {
		coverKey: "dawn",
		forWhen: "The night before an exam",
		items,
		name,
		needs: [{ label: "Exams", slug: "exams" }],
	});
	const added = await u.t.mutation(api.kits.install.add, {
		kitId,
		source: "shelf",
	});
	if (!added.ok) {
		throw new Error("couldn't add the kit");
	}
	await vi.advanceTimersByTimeAsync(1);
	await u.root.finishInProgressScheduledFunctions();
	return await copyOf(u, added.installId);
}

export async function copyOf(u: SeededUser, installId: Id<"kit_installs">) {
	const row = await u.root.run((ctx) => ctx.db.get("kit_installs", installId));
	if (!row) {
		throw new Error("no install");
	}
	return row;
}

export const keyOf = (copy: Doc<"kit_installs">, i = 0) => {
	const key = copy.items[i]?.itemKey;
	if (!key) {
		throw new Error("no such item");
	}
	return key;
};

/** Says a person made the kit, under their first name. */
export const madeByPerson = (
	{ kitId }: Doc<"kit_installs">,
	maker: SeededUser
) =>
	maker.root.run((ctx) =>
		ctx.db.patch("kits", kitId, {
			credit: { firstName: "Efua", kind: "person" },
			makerType: "user",
			makerUserId: maker.profileId,
		})
	);

/** Puts every block in the shape rows had at first, `kitIds` alone. */
export const asFirstShape = (u: SeededUser) =>
	u.root.run(async (ctx) => {
		for (const { _id, from } of await ctx.db
			.query("kit_maker_blocks")
			.collect()) {
			await ctx.db.patch("kit_maker_blocks", _id, {
				from: undefined,
				kitIds: from?.map(({ kitId }) => kitId),
			});
		}
	});

export const blockMakerOf = (u: SeededUser, kitId: Id<"kits">) =>
	u.t.mutation(api.kits.blocks.block, { kitId });
