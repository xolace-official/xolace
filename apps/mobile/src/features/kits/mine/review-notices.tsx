import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import { YOUR_KITS } from "../copy";
import { ReviewWhy } from "../submit/review-why";
import { useYourKitsScreen } from "./your-kits-data";

/** "Exam night is on the shelf.", or what the team asked for and why: a tap opens the kit. */
export function ReviewNotices() {
	const { actions, reviewed } = useYourKitsScreen();
	return reviewed.map(({ id, kind, kitId, kitName, note, reason }, i) => (
		<PressScale
			accessibilityRole="button"
			className="mb-2 gap-1 rounded-card bg-accent-wash p-4"
			key={id}
			onPress={() => actions.openKit(kitId)}
			testID={`your-kits-reviewed-${i}`}
		>
			<AppText variant="callout" weight="semibold">
				{YOUR_KITS.reviewed[kind](kitName)}
			</AppText>
			<ReviewWhy note={note} reason={reason} />
		</PressScale>
	));
}
