import { Alert } from "react-native";
import { KIT_PAGE } from "../copy";

const COPY = KIT_PAGE.add.unchecked;

/**
 * Before anything from a kit Xolace hasn't checked becomes theirs, every time:
 * the kit, or an item they add back (#1240). The server refuses both without it.
 */
export const askUnchecked = (onAdd: () => void) =>
	Alert.alert(
		COPY.title,
		COPY.body,
		[
			{ style: "cancel", text: COPY.notNow },
			{ onPress: onAdd, text: COPY.confirm },
		],
		{ cancelable: true }
	);
