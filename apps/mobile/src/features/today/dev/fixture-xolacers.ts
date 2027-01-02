import type { Id } from "@xolace/backend/dataModel";
import type { XolacersView } from "../xolacers/xolacers-model";

const faces = ["Ash", "River", "Wren"].map((name) => ({
	id: name as Id<"emotional_profiles">,
	name,
}));

/** The line under the Reflect card. */
export const FIXTURE_XOLACERS = {
	away: { faces, here: 0 },
	here: { faces, here: 2 },
	none: null,
	one: { faces: faces.slice(0, 1), here: 1 },
} as const satisfies Record<string, XolacersView | null>;
