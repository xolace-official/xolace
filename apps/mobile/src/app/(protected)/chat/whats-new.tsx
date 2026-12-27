import { Intro } from "@/features/chat/intro/intro";
import { useWhatsNew } from "@/features/chat/intro/use-intro";
import { CHAT_V1_MOUNTED } from "@/features/chat/mounted";
import { ReturnTo } from "@/lib/return-to";

export default function WhatsNewRoute() {
	return CHAT_V1_MOUNTED ? <WhatsNew /> : <ReturnTo href="/connect" />;
}

/** Connect has the holding screen for while chat is off. */
function WhatsNew() {
	const page = useWhatsNew();
	return page ? <Intro {...page} /> : <ReturnTo href="/connect" />;
}
