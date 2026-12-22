import { CareSheet } from "@/components/shared/care-sheet";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { KIT_SHARE } from "./copy";
import type { ShareKit } from "./use-share-kit";

/** Over the screen they shared from, when the kit's words read as a crisis: nothing went out. */
export function ShareCare({ share }: { share: ShareKit }) {
	return (
		<CareSheet
			copy={KIT_SHARE.care}
			from="kit_words"
			onClose={share.closeCare}
			onLeave={share.closeCare}
			open={share.care}
			reduced={useEffectiveReducedMotion()}
		/>
	);
}
