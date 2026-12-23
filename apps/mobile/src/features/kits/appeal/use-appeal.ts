import { captureException } from "@sentry/react-native";
import { api } from "@xolace/backend/api";
import { useAction } from "convex/react";
import { ConvexError } from "convex/values";
import { router } from "expo-router";
import { useState } from "react";
import { Keyboard } from "react-native";
import { toast } from "@/components/shared/toast";
import { askAge } from "@/lib/age-ask";
import { playAffirmativePress } from "@/lib/haptics";
import { useSingleFlight } from "@/lib/use-single-flight";
import { useHere } from "../use-here";
import { APPEAL } from "./copy";

const AGE_NEEDED = new ConvexError({ code: "age_required" });

export interface Appeal {
	/** The note reads as a crisis: the care sheet is open, and nothing was sent. */
	care: boolean;
	closeCare: () => void;
	send: (note: string) => void;
	sending: boolean;
}

/** Asking for another look at a kit the team turned down (#1245). */
export function useAppeal(kitId: string): Appeal {
	const appeal = useAction(api.kits.review.appeal);
	const sending = useSingleFlight();
	const here = useHere();
	const [care, setCare] = useState(false);

	const say = (words: string, variant: "danger" | "warning") => {
		if (here.current) {
			toast(words, { variant });
		}
	};

	const sendIt = async (note: string) => {
		const result = await appeal({ kitId, note });
		if (result.ok) {
			// Left meanwhile: the kit's page says it's being looked at.
			if (here.current) {
				toast(APPEAL.sent, { haptic: playAffirmativePress });
				router.back();
			}
			return;
		}
		if (result.code === "crisis") {
			Keyboard.dismiss();
			setCare(true);
			return;
		}
		if (result.code === "age_required") {
			askAge({
				error: AGE_NEEDED,
				retry: () => send(note),
				surface: "kit_submission",
			});
			return;
		}
		say(APPEAL.say[result.code], "warning");
	};

	const send = (note: string) => {
		sending.run(async () => {
			try {
				await sendIt(note);
			} catch (error) {
				captureException(error);
				say(APPEAL.failed, "danger");
			}
		});
	};

	return {
		care,
		closeCare: () => setCare(false),
		send,
		sending: sending.busy,
	};
}
