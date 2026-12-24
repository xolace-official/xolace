import type { api } from "@xolace/backend/api";
import type { FunctionReturnType } from "convex/server";

type PageRead = Exclude<
	FunctionReturnType<typeof api.kits.page.get>,
	{ kind: "closed" }
>;

/**
 * The person who made a kit, for its menu's "Block ‹name›" or "Unblock ‹name›".
 * Once blocked they may have no name here: the kit may read "A former maker" since.
 */
export type MakerBlock =
	| { blocked: false; name: string }
	| { blocked: true; name?: string };

/** Nothing on a kit whose maker can't be blocked. */
export function makerBlockOf({ kit, makerBlock }: PageRead): {
	makerBlock?: MakerBlock;
} {
	const { credit } = kit.maker;
	const name = credit?.kind === "person" ? credit.firstName : undefined;
	if (makerBlock === "blocked") {
		return { makerBlock: { blocked: true, name } };
	}
	return makerBlock === "can_block" && name
		? { makerBlock: { blocked: false, name } }
		: {};
}
