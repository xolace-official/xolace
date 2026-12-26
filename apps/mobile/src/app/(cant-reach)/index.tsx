import { OpenSavedChats } from "@/features/chat/saved/open-saved-chats";
import { useSavedChats } from "@/features/chat/saved/use-saved-chats";
import { CantReachHold } from "@/features/launch/cant-reach-hold";

export default function CantReachRoute() {
	const hasSavedChats = useSavedChats();
	return (
		<CantReachHold>{hasSavedChats ? <OpenSavedChats /> : null}</CantReachHold>
	);
}
