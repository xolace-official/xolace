import type { Id } from "@xolace/backend/dataModel";
import type { InstalledRow, MadeRow, MakeOffer } from "../mine/your-kits-model";
import { TEAM_KIT, XOLACER_KIT } from "./fixtures";

/** "Your kits" with two kits added, newest first. */
export const YOUR_INSTALLED: InstalledRow[] = [TEAM_KIT, XOLACER_KIT].map(
	(kit, i) => ({
		installId: `install_${i}` as Id<"kit_installs">,
		kit: {
			coverKey: kit.coverKey,
			id: kit.id,
			itemKinds: kit.items.map((item) => item.kind),
			maker: kit.maker,
			name: kit.name,
			needs: kit.needs,
		},
		// The second one's maker sent a newer version (#1243).
		...(i === 1 ? { update: true as const } : {}),
	})
);

export const YOUR_MADE: MadeRow[] = YOUR_INSTALLED.slice(0, 1).map(
	({ kit }) => ({
		kit: {
			...kit,
			coverKey: "ember",
			maker: { type: "user" as const },
			remixOf: {},
		},
		numbers: { addedBand: 20, helpedTenths: 7 },
		state: "listed",
	})
);

export const MAKE_OFFER: MakeOffer = {
	more: 3,
	names: ["your walk round the block", "your call with Kofi"],
};
