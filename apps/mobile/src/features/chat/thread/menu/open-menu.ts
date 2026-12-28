import type { ViewInstance } from "react-native";
import { playAffirmativePress } from "@/lib/haptics";
import { serverTime } from "../../server-clock";
import type { MessageRow } from "../timeline/rows";
import { offersOf } from "./offers";
import type { Hold } from "./use-message-menu";

/** Opens the menu of a message, around where it is on the screen now. */
export const openMenuOver = (
	view: ViewInstance | null,
	row: MessageRow,
	canSend: boolean,
	hold: Hold
) =>
	view?.measureInWindow((x, y, width, height) => {
		playAffirmativePress();
		const at = serverTime(Date.now());
		hold.open({
			at,
			frame: { height, width, x, y },
			id: row.id,
			offers: offersOf(row, canSend, at),
			text: row.text,
		});
	});
