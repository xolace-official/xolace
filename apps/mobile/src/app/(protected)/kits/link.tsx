import { useRouter } from "expo-router";
import { KitLinkSheet } from "@/features/kits/link/paste/paste-kit-link";
import { usePasteKitLink } from "@/features/kits/link/paste/use-paste-kit-link";
import { LANDING } from "@/lib/landing";
import { ReturnTo } from "@/lib/return-to";

/**
 * "Got a kit link?" once after a sign-in (#1242): a kept link opens its kit once
 * this sheet has gone. Opened when it isn't due, it goes to Today.
 */
export default function KitLinkRoute() {
	const router = useRouter();
	const close = () => router.back();
	const kit = usePasteKitLink(close);
	return kit.offered === false ? (
		<ReturnTo href={LANDING} />
	) : (
		<KitLinkSheet kit={kit} onClose={close} />
	);
}
