import { useRouter } from "expo-router";
import { GiftCodeSheet } from "@/features/gifts/claim/enter/gift-code-sheet";
import { keepGiftCode } from "@/features/gifts/link/pending-gift";

/**
 * "Have a gift code?" from the sign-in screen (#1027): signed out, so the code
 * is kept on the device and its claim sheet opens once sign-in and signup finish.
 */
export default function GiftCodeRoute() {
	const router = useRouter();
	return (
		<GiftCodeSheet keep onClose={() => router.back()} onCode={keepGiftCode} />
	);
}
