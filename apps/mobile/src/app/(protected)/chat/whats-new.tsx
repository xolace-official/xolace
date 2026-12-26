import { Intro } from "@/features/chat/intro/intro";
import { useWhatsNew } from "@/features/chat/intro/use-intro";

export default function WhatsNewRoute() {
	return <Intro {...useWhatsNew()} />;
}
