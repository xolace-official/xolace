import { api } from "@xolace/backend/api";
import type { Id } from "@xolace/backend/dataModel";
import { useAction, useConvex, useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { useEffect, useRef, useState } from "react";
import { toast } from "@/components/shared/toast";
import { askAge } from "@/lib/age-ask";
import { useConnected } from "@/lib/connection/use-connection";
import { NEEDS_CONNECTION } from "@/lib/connection/use-needs-connection";
import { convexErrorCode } from "@/lib/convex-error-code";
import { useMarkToolUsed } from "@/lib/tool-use/use-mark-tool-used";
import { ownerOf, useChatGeneration } from "../cache/chat-store";
import type { Page } from "./ask-model";
import { ASKING } from "./copy";
import { useSheet } from "./use-sheet";

export interface Asked {
	/** Absent until the page has loaded. */
	name?: string;
	profileId: Page["xolacerProfileId"];
	/** The kindling step that asking completes. */
	stepId?: string;
}

const isAge = (error: unknown) => {
	const code = convexErrorCode(error);
	return code === "age_required" || code === "age_restricted";
};

/**
 * Sends a Xolacer a request, now or not at all. `onSent` comes before the sheet closes. After a
 * refusal the page says why, as the server's answer for it changes too.
 */
export function useAsk(
	{ name, profileId, stepId }: Asked,
	{ onSent }: { onSent?: () => void } = {}
) {
	const convex = useConvex();
	const mine = useChatGeneration();
	const sheet = useSheet();
	const connected = useConnected();
	/** As it is now, for the birth date sheet, which asks again with the values from before it. */
	const connectedNow = useRef(connected);
	// biome-ignore lint/plugin/no-unreasoned-effect: keeps the connection for the birth date sheet's retry, which has the values from when it opened.
	useEffect(() => {
		connectedNow.current = connected;
	}, [connected]);
	const request = useAction(api.xolacers.requests.requestNow);
	const completeStep = useMutation(api.paths.completeStep);
	const markToolUsed = useMarkToolUsed();
	const [sending, setSending] = useState(false);
	/** From the first tap: a second can come before the button has drawn that one. */
	const busy = useRef(false);

	/**
	 * The connection went before the answer came, which says nothing of the request. Asked without
	 * the page's `now`, so that the answer isn't the one the page already has.
	 */
	const wentThrough = async () => {
		const page = await convex
			.query(api.xolacers.roster.profile, { xolacerProfileId: profileId })
			.catch(() => null);
		const state = page?.ask?.state;
		return state === "requested" || state === "accepted";
	};

	const send = async (
		clerkUserId: string
	): Promise<{ error: unknown } | null> => {
		try {
			await request({ clerkUserId, xolacerProfileId: profileId });
			return null;
		} catch (error) {
			const sent = !(error instanceof ConvexError) && (await wentThrough());
			return sent ? null : { error };
		}
	};

	const sent = () => {
		onSent?.();
		if (stepId) {
			// A step that isn't ticked off takes nothing away from the request.
			completeStep({ stepId: stepId as Id<"path_steps"> }).catch(
				() => undefined
			);
		}
		markToolUsed({ kind: "xolacer" }, "xolacer_requested");
		if (sheet.inFront()) {
			sheet.close();
		}
		const { body, title } = ASKING.toast.sent;
		toast(title, { description: name && body(name) });
	};

	const notSent = (error: unknown) => {
		if (isAge(error) && sheet.inFront()) {
			askAge({ error, retry: ask, surface: "xolacer_chat" });
			return;
		}
		const { body, title } = ASKING.toast.failed;
		toast(title, {
			// The server's no, which a better connection wouldn't change.
			description: error instanceof ConvexError ? undefined : body,
			variant: "danger",
		});
	};

	const ask = async () => {
		const clerkUserId = ownerOf(mine);
		if (!clerkUserId || busy.current) {
			return;
		}
		if (!connectedNow.current) {
			toast(NEEDS_CONNECTION);
			return;
		}
		busy.current = true;
		setSending(true);
		const failed = await send(clerkUserId);
		busy.current = false;
		setSending(false);
		if (ownerOf(mine) === null) {
			return;
		}
		if (failed) {
			notSent(failed.error);
		} else {
			sent();
		}
	};

	return { ask, sending, sheet };
}
