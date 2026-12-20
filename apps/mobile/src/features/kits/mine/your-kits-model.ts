import type { api } from "@xolace/backend/api";
import type { FunctionReturnType } from "convex/server";

type MineRead = FunctionReturnType<typeof api.kits.mine.list>;
export type InstalledRow = NonNullable<MineRead>["installed"][number];

export type YourKitsState =
	| { phase: "loading" }
	/** Kits are switched off: the screen says so, and You hides its row. */
	| { phase: "closed" }
	| { phase: "ready"; installed: InstalledRow[] };

/** What "Your kits" draws from `kits.mine.list`. Made by you joins it with making kits. */
export function yourKitsState(read: MineRead | undefined): YourKitsState {
	if (read === undefined) {
		return { phase: "loading" };
	}
	if (read === null) {
		return { phase: "closed" };
	}
	return { installed: read.installed, phase: "ready" };
}
