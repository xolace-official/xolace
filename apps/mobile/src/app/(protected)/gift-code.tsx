import { useRouter } from "expo-router";
import { GiftCodeSheet } from "@/features/gifts/claim/enter/gift-code-sheet";
import { noteGiftOpened } from "@/features/gifts/link/pending-gift";

/** "Have a gift code?" once after onboarding (#1027): a code opens its claim sheet. */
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
		/>
	);
}
