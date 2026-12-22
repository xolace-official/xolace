import { KIT_LIMITS } from "@xolace/backend/shared";
import { ActivityIndicator, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Loading } from "@/components/shared/loading";
import { PressScale } from "@/components/shared/press-scale";
import type { KitNeed } from "@/components/support-kit/support-kit-model";
import { cn } from "@/lib/cn";
import { NO_AUTOCAPTURE } from "@/lib/no-autocapture";
import { MAKE_KIT } from "../copy";
import { WordsField } from "../item/words-field";
import { useMakeKitScreen } from "../make-data";
import type { MakeKit } from "../make-model";

const COPY = MAKE_KIT.steps.when;

/**
 * For when: the moment it's for, in their words, and one to three needs. The
 * needs' taps never reach PostHog: a need says what someone is going through.
 * Changing a kit, only the moment: its needs are the team's to keep (#1243).
 */
export function WhenStep({
	kit,
	needs,
}: {
	kit: MakeKit;
	needs: readonly KitNeed[] | undefined;
}) {
	const { actions } = useMakeKitScreen();
	const field = (
		<>
			<AppText accessibilityRole="header" variant="title">
				{COPY.title}
			</AppText>
			<WordsField
				example={COPY.placeholder}
				label={COPY.label}
				max={KIT_LIMITS.forWhenMaxChars}
				onChange={actions.setForWhen}
				testID="make-kit-for-when"
				value={kit.forWhen}
			/>
		</>
	);
	if (kit.from === "edit") {
		return field;
	}
	return (
		<>
			{field}
			<AppText color="muted" variant="callout">
				{COPY.line}
			</AppText>
			{needs ? (
				<View className="flex-row flex-wrap gap-2" {...NO_AUTOCAPTURE}>
					{needs.map(({ label, slug }) => {
						const on = kit.needs.includes(slug);
						return (
							<PressScale
								accessibilityLabel={label}
								accessibilityRole="checkbox"
								accessibilityState={{ checked: on }}
								className={cn(
									"rounded-full px-4 py-2.5",
									on ? "bg-accent-wash" : "bg-surface-secondary"
								)}
								key={slug}
								onPress={() => actions.toggleNeed(slug)}
								testID={`make-kit-need-${slug}`}
							>
								<AppText
									color={on ? "accentInk" : "foreground"}
									variant="callout"
									weight={on ? "semibold" : undefined}
								>
									{label}
								</AppText>
							</PressScale>
						);
					})}
				</View>
			) : (
				<Loading>
					<ActivityIndicator />
				</Loading>
			)}
		</>
	);
}
