import { api } from "@xolace/backend/api";
import { useMutation } from "convex/react";
import { useNavigation } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Alert } from "react-native";
import { toast } from "@/components/shared/toast";
import { onceInFront } from "@/lib/age-ask";
import { useConnected } from "@/lib/connection/use-connection";
import { NEEDS_CONNECTION } from "@/lib/connection/use-needs-connection";
import { convexErrorCode } from "@/lib/convex-error-code";
import { ownerOf, useChatGeneration } from "../cache/chat-store";
import { COPY } from "../copy";
import { blockBody, placeOf } from "../report/report-model";
import type { Page } from "./ask-model";

/**
 * Blocks a Xolacer from their page, once they are sure. `blocked` is their page as it was, from
 * then until `leave` (what `askToBlock` was given) has closed it: the server takes it away before that.
 */
export function useBlock<Held extends { page: Page }>() {
	const navigation = useNavigation();
	const mine = useChatGeneration();
	const connected = useConnected();
	/** As it is now, for a question they answer later. */
	const connectedNow = useRef(connected);
	// biome-ignore lint/plugin/no-unreasoned-effect: keeps the connection for the alert's button, which has the values from when it was asked.
	useEffect(() => {
		connectedNow.current = connected;
	}, [connected]);
	const send = useMutation(api.xolacers.beforeChat.blockXolacer);
	const [blocked, setBlocked] = useState<Held | undefined>(undefined);

	const canAsk = () => {
		if (!connectedNow.current) {
			// Convex would hold it, and block them whenever the phone is back.
			toast(NEEDS_CONNECTION);
		}
		return connectedNow.current;
	};

	const block = async (held: Held, leave: () => void) => {
		const clerkUserId = ownerOf(mine);
		if (!(clerkUserId && canAsk())) {
			return;
		}
		setBlocked(held);
		const { displayName, xolacerProfileId } = held.page;
		try {
			await send({ clerkUserId, xolacerProfileId });
			if (ownerOf(mine) === null) {
				// A ban came before the answer. Once it is lifted the page is there again, to use.
				setBlocked(undefined);
			} else {
				toast(COPY.composer.blocked(displayName));
				onceInFront(navigation, leave);
			}
		} catch (error) {
			setBlocked(undefined);
			if (ownerOf(mine) !== null) {
				toast(COPY.settings.failed.title, {
					// A code is the server's no, which a better connection wouldn't change.
					description: convexErrorCode(error)
						? undefined
						: COPY.settings.failed.body,
					variant: "danger",
				});
			}
		}
	};

	return {
		askToBlock: (held: Held, leave: () => void) => {
			if (!canAsk()) {
				return;
			}
			const { cancel, confirm, title } = COPY.block;
			const name = held.page.displayName;
			Alert.alert(title(name), blockBody(name, placeOf(held.page)), [
				{ style: "cancel", text: cancel },
				{
					onPress: () => block(held, leave),
					style: "destructive",
					text: confirm,
				},
			]);
		},
		blocked,
	};
}
