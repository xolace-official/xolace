import { captureException } from "@sentry/react-native";
import { api } from "@xolace/backend/api";
import { useAction, useConvex } from "convex/react";
import { type SetStateAction, useRef, useState } from "react";
import { MINUTE_MS, queryNow } from "@/lib/convex/use-query-now";
import { kitFromEditing } from "../make/edit-kit";
import type { MakeKit } from "../make/make-model";
import { type ShelfKit, shelfKit } from "./shelf-words";
import { type Blocked, type Start, submitRefusal } from "./submit-model";

export interface OpenKit {
	/** Xolace is still reading its words for what must change. */
	looking: boolean;
	phase: "ready";
	/** The kit as the server has it: `shelf.kit` is another one once they change it. */
	savedKit: MakeKit;
	shelf: ShelfKit;
	start: Start;
	/** Its words couldn't be read here; sending reads them again. */
	unread: boolean;
}

export type KitToSubmit =
	| { phase: "loading" | "failed" | "closed" }
	| {
			canAppeal?: boolean;
			creditHelps?: boolean;
			phase: "blocked";
			why: Blocked;
	  }
	| OpenKit;

/**
 * The kit to put on the shelf, as its live version has it, then what in its
 * words must change first. Read once, not subscribed to: nothing that arrives
 * later writes over what they're changing.
 */
export function useKitToSubmit(kitId: string) {
	const convex = useConvex();
	const look = useAction(api.kits.review.wording);
	const [read, setRead] = useState<KitToSubmit>({ phase: "loading" });

	/** `again`: a version that was decided, to send with another name or campus. */
	const open = async (again = false): Promise<KitToSubmit> => {
		const at = { kitId, now: queryNow(MINUTE_MS) };
		const start = await convex.query(api.kits.review.start, at);
		if (start?.blocked && !(again && start.blocked === "already_reviewed")) {
			return {
				canAppeal: start.canAppeal,
				creditHelps: start.creditHelps,
				phase: "blocked",
				why: start.blocked,
			};
		}
		// After `start`: a version newer than the one it names is refused as `changed`.
		const editing = start && (await convex.query(api.kits.make.editing, at));
		if (!editing) {
			return { phase: "closed" };
		}
		const shelf = shelfKit(kitFromEditing(editing));
		return {
			looking: false,
			phase: "ready",
			savedKit: shelf.kit,
			shelf,
			start,
			unread: false,
		};
	};

	const lookOver = async (kit: OpenKit): Promise<KitToSubmit> => {
		const result = await look({ kitId, versionId: kit.start.versionId });
		if (result.ok) {
			const shelf = shelfKit(kit.savedKit, result.wording);
			return { ...kit, savedKit: shelf.kit, shelf };
		}
		if (result.code === "unread" || result.code === "changed") {
			return { ...kit, unread: true };
		}
		const refusal = submitRefusal(result.code);
		return "blocked" in refusal
			? { phase: "blocked", why: refusal.blocked }
			: { phase: "closed" };
	};

	/** The newest load's number: an older one that answers late changes nothing. */
	const newest = useRef(0);
	const load = async (again = false) => {
		newest.current += 1;
		const mine = newest.current;
		const show = (to: SetStateAction<KitToSubmit>) => {
			if (mine === newest.current) {
				setRead(to);
			}
		};
		try {
			const kit = await open(again);
			if (kit.phase !== "ready") {
				show(kit);
				return;
			}
			show({ ...kit, looking: true });
			show(await lookOver(kit));
		} catch (error) {
			captureException(error);
			// The kit is on screen: only its words went unread.
			show((now) =>
				now.phase === "ready"
					? { ...now, looking: false, unread: true }
					: { phase: "failed" }
			);
		}
	};

	return { load, open, read, setRead };
}
