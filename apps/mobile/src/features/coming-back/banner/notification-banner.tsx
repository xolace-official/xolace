import { GlassBanner } from "@/components/shared/glass-banner";
import { BANNER } from "../copy";

/** A tapped notification, in Xolace's glass banner; a tap dismisses it. */
export function NotificationBanner({
	content,
	onDismiss,
}: {
	content: string;
	onDismiss: () => void;
}) {
	return (
		<GlassBanner
			caption={BANNER.dismiss}
			content={content}
			eyebrow={BANNER.eyebrow}
			hint={BANNER.dismiss}
			onDismiss={onDismiss}
		/>
	);
}
