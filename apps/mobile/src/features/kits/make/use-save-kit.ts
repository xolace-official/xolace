import { api } from "@xolace/backend/api";
import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { versionArgs } from "./edit-kit";
import { type MakeKit, saveArgs } from "./make-model";
import type { MakeWay } from "./use-draft";

type SaveResult = FunctionReturnType<typeof api.kits.make.save>;
export type Saved = Extract<SaveResult, { ok: true }>;
type VersionResult = FunctionReturnType<typeof api.kits.make.saveVersion>;
export type SaveRefusal = Exclude<
	SaveResult | VersionResult,
	{ ok: true }
>["code"];

/**
 * Saves the kit in hand: a new one, or the next version of one they made
 * (#1243), which has nothing to say back (`saved` null).
 */
export function useSaveKit({ from, kitId, prompted }: MakeWay) {
	const saveKit = useMutation(api.kits.make.save);
	const saveVersion = useMutation(api.kits.make.saveVersion);

	return async (
		kit: MakeKit
	): Promise<
		{ code: SaveRefusal; ok: false } | { ok: true; saved: Saved | null }
	> => {
		if (from === "edit") {
			const changed = await saveVersion(versionArgs(kit, kitId ?? ""));
			return changed.ok ? { ok: true, saved: null } : changed;
		}
		const made = await saveKit(
			saveArgs(kit, { from, now: Date.now(), prompted, remixOfKitId: kitId })
		);
		return made.ok ? { ok: true, saved: made } : made;
	};
}
