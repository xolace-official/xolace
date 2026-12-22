import { Share } from "react-native";

/**
 * The phone's own share sheet with the link and nothing else (#1194): no kit
 * name, need or maker beside it. True once it's passed on; Android always says so.
 */
export async function shareLink(url: string): Promise<boolean> {
	const { action } = await Share.share(
		process.env.EXPO_OS === "ios" ? { url } : { message: url }
	);
	return action === Share.sharedAction;
}
