import { useRouter } from "expo-router";
import { GiftCodeSheet } from "@/features/gifts/claim/enter/gift-code-sheet";
import { noteGiftOpened } from "@/features/gifts/link/pending-gift";
import { PasteKitLink } from "@/features/kits/link/paste/paste-kit-link";

/**
 * "Have a gift code?" once after onboarding (#1027): a code opens its claim
 * sheet. On an iPhone no kit link has reached, the one place to paste one (#1242):
 * a kept link opens its kit once this sheet has gone.
 */
export default function GiftCodeRoute() {
	const router = useRouter();
	return (
		<GiftCodeSheet
			keep={false}
			onClose={() => router.back()}
			onCode={(code) => {
				noteGiftOpened();
				router.replace({ params: { code }, pathname: "/gift/[code]" });
			}}
		>
			<PasteKitLink onKept={() => router.back()} />
		</GiftCodeSheet>
	);
}
