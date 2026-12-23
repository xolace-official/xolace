import { api } from "@xolace/backend/api";
import type { Id } from "@xolace/backend/dataModel";
import { useQuery } from "convex/react";

/** A Xolacer's kits on the shelf, newest first; none while it loads, or with kits off. */
export const useXolacerKits = (xolacerProfileId: Id<"emotional_profiles">) =>
	useQuery(api.kits.xolacer.onShelf, { xolacerProfileId }) ?? [];
