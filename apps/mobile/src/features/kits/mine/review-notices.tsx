import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import { ReviewWhy } from "../review-why";
import { YOUR_KITS } from "./copy";
import { useYourKitsScreen } from "./your-kits-data";
import { opensKit } from "./your-kits-model";

/** "Exam night is on the shelf.", or what the team asked for and why: a tap opens the kit. */
export function ReviewNotices() {
	const { actions, reviewed } = useYourKitsScreen();
	return reviewed.map(({ id, item, kind, kitId, kitName, note, reason }, i) => {
		const opens = opensKit({ kind });
		return (
			<PressScale
				accessibilityRole={opens ? "button" : "text"}
				className="mb-2 gap-1 rounded-card bg-accent-wash p-4"
				disabled={!opens}
				key={id}
				onPress={() => actions.openKit(kitId)}
				testID={`your-kits-reviewed-${i}`}
			>
				<AppText variant="callout" weight="semibold">
					{YOUR_KITS.reviewed[kind](kitName, item)}
				</AppText>
				<ReviewWhy note={note} reason={reason} />
			</PressScale>
		);
	});
}
