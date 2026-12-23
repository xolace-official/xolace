import { captureException } from "@sentry/react-native";
import { api } from "@xolace/backend/api";
import { useAction, useConvex } from "convex/react";
import { useState } from "react";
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
	| { phase: "blocked"; why: Blocked }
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

	const open = async (): Promise<KitToSubmit> => {
		const at = { kitId, now: queryNow(MINUTE_MS) };
		const start = await convex.query(api.kits.review.start, at);
		if (start?.blocked) {
			return { phase: "blocked", why: start.blocked };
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

	const load = async () => {
		try {
			const kit = await open();
			if (kit.phase !== "ready") {
				setRead(kit);
				return;
			}
			setRead({ ...kit, looking: true });
			setRead(await lookOver(kit));
		} catch (error) {
			captureException(error);
			// The kit is on screen: only its words went unread.
			setRead((now) =>
				now.phase === "ready"
					? { ...now, looking: false, unread: true }
					: { phase: "failed" }
			);
		}
	};

	return { load, open, read, setRead };
}
