import type { Id } from "@xolace/backend/dataModel";
import type { KitOffer } from "./kit-offer";

/** A kit item as it's offered, for the dev states and tests that draw one. */
export const FIXTURE_KIT_OFFER: KitOffer = {
	installId: "fixture-install" as Id<"kit_installs">,
	itemKey: "i1",
	kind: "plain",
	kitId: "fixture-kit" as Id<"kits">,
	name: "One page, ten minutes",
	need: "Exams",
};
