import type { api } from "@xolace/backend/api";
import type { FunctionReturnType } from "convex/server";

export type Directory = FunctionReturnType<
	typeof api.xolacers.roster.directory
>;
type Listed = Directory["xolacers"][number];
type ChatStatus = FunctionReturnType<typeof api.chat.reads.status>;
type AgeStatus = FunctionReturnType<
	typeof api.age.declarations.status
>["status"];

export interface XolacersView {
	/** Who is in the app right now comes first. */
	faces: {
		id: Listed["xolacerProfileId"];
		name: string;
		photoUrl?: string;
	}[];
	/** How many of them are. */
	here: number;
}

const FACES = 3;

/**
 * Whether the line may ask them over: chat is there for them, and they aren't known to be under
 * 18, whom a Xolacer's page turns away. Undefined until the server says.
 */
export function mayAsk(
	chat: ChatStatus | undefined,
	age: AgeStatus | undefined
): boolean | undefined {
	if (chat && (!chat.live || chat.banned)) {
		return false;
	}
	if (age === "13_17" || age === "under_13") {
		return false;
	}
	return chat && age ? true : undefined;
}

/** Only who would take a request from them now: the line never leads to a list of refusals. */
const canBeAsked = ({ ask }: Listed) =>
	ask.state === "can" || ask.state === "expired";

/** Null when there is nobody they can ask. `reachable`: false drops who is here, which may be old. */
export function xolacersView(
	{ askAnyone, xolacers }: Directory,
	reachable: boolean
): XolacersView | null {
	const open = askAnyone ? [] : xolacers.filter(canBeAsked);
	if (open.length === 0) {
		return null;
	}
	return {
		faces: open
			.toSorted((a, b) => Number(b.present) - Number(a.present))
			.slice(0, FACES)
			.map((x) => ({
				id: x.xolacerProfileId,
				name: x.displayName,
				photoUrl: x.photoUrl,
			})),
		here: reachable ? open.filter((x) => x.present).length : 0,
	};
}
