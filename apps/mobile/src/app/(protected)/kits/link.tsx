import { useRouter } from "expo-router";
import { KitLinkSheet } from "@/features/kits/link/paste/paste-kit-link";
import { usePasteKitLink } from "@/features/kits/link/paste/use-paste-kit-link";

/** "Got a kit link?" once after a sign-in (#1242): a kept link opens its kit once this sheet has gone. */
export default function KitLinkRoute() {
	const router = useRouter();
	const close = () => router.back();
	return <KitLinkSheet kit={usePasteKitLink(close)} onClose={close} />;
}
