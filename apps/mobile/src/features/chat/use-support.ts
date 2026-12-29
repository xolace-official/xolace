import { Linking } from "react-native";
import { toast } from "@/components/shared/toast";
import { COPY } from "./copy";

/** Opens a mail to Xolace. Called on Linking, never detached: its openURL reads `this`. */
export const emailSupport = async () => {
	const { address, noMail } = COPY.banned;
	try {
		await Linking.openURL(`mailto:${address}`);
	} catch {
		toast(noMail);
	}
};
