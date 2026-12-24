import { Alert } from "react-native";

interface Confirm {
	body: string;
	cancel: string;
	confirm: string;
	title: string;
}

/** Asks before something on the page's ⋯ menu that takes a kit or its maker away. */
export const confirmed = (copy: Confirm, onPress: () => void) =>
	Alert.alert(
		copy.title,
		copy.body,
		[
			{ style: "cancel", text: copy.cancel },
			{ onPress, style: "destructive", text: copy.confirm },
		],
		// Android: tapping outside the alert cancels it too.
		{ cancelable: true }
	);
