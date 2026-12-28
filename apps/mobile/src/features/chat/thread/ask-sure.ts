import { Alert } from "react-native";
import type { HoldRating } from "../rating/use-rises";

type Words = Record<"body" | "cancel" | "confirm" | "title", string>;
export type AskSure = (words: Words, does: () => Promise<void>) => void;

/**
 * Asks before what can't be undone. The rating sheet, which would open behind the alert, waits
 * until that is done: after a block it has nothing to ask.
 */
export const askSureWith =
	(hold: HoldRating): AskSure =>
	({ body, cancel, confirm, title }, does) => {
		const over = () => hold("alert", false);
		hold("alert", true);
		Alert.alert(title, body, [
			{ onPress: over, style: "cancel", text: cancel },
			{
				onPress: () => does().finally(over),
				style: "destructive",
				text: confirm,
			},
		]);
	};
