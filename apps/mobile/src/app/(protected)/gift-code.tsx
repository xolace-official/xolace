import { useRouter } from "expo-router";
import { GiftCodeSheet } from "@/features/gifts/claim/enter/gift-code-sheet";
import { noteGiftOpened } from "@/features/gifts/link/pending-gift";
import { PasteKitLinkRow } from "@/features/kits/link/paste/paste-kit-link";
import { usePasteKitLink } from "@/features/kits/link/paste/use-paste-kit-link";

/**
 * "Have a gift code?" once after onboarding (#1027): a code opens its claim
 * sheet. It also offers to paste a kit's link when that hasn't been offered yet
 * (#1242); a kept link opens its kit once this sheet has gone.
 */
export default function GiftCodeRoute() {
	const router = useRouter();
	const kit = usePasteKitLink(() => router.back());
	return (
		<GiftCodeSheet
			// The keyboard would cover the Paste button, so it waits to know.
			autoFocus={kit.offered === false}
			keep={false}
			onClose={() => router.back()}
			onCode={(code) => {
				noteGiftOpened();
				router.replace({ params: { code }, pathname: "/gift/[code]" });
			}}
		>
			{kit.offered ? (
				<PasteKitLinkRow onPaste={kit.paste} refused={kit.refused} />
			) : null}
		</GiftCodeSheet>
	);
}
