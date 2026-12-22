import { AppText } from "@/components/shared/app-text";
import { SUPPORT_KIT } from "@/components/support-kit/copy";

/** Under the maker of a kit shared by link: Xolace hasn't read it (#1240). */
export function UncheckedLine({ center = false }: { center?: boolean }) {
	return (
		<AppText
			center={center}
			color="muted"
			testID="kit-shared-by-link"
			variant="footnote"
		>
			{SUPPORT_KIT.sharedByLink}
		</AppText>
	);
}
