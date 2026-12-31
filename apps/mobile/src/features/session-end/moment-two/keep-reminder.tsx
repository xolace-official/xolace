import { Switch, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import { a11yHidden } from "@/lib/utils";
import { COPY } from "../copy";
import { useSessionEnd } from "../session-end-data";

const K = COPY.keep;
const ROW = "min-h-11 flex-row items-center justify-between gap-3";

/** One reminder of the question they just kept, off unless they turn it on. */
export function KeepReminder() {
	const { actions, state } = useSessionEnd();
	const reminder = state.question?.reminder;
	if (!reminder) {
		return null;
	}
	if (reminder === "out-of-reach") {
		return (
			<View testID="keep-question-unreachable">
				<AppText color="muted" variant="footnote">
					{K.unreachable}
				</AppText>
				<PressScale
					accessibilityRole="button"
					className="min-h-11 justify-center self-start"
					hitSlop={8}
					onPress={actions.openReminderSettings}
				>
					<AppText variant="footnote" weight="semibold">
						{K.reminderSettings}
					</AppText>
				</PressScale>
			</View>
		);
	}
	return (
		<View className={ROW}>
			<View className="flex-1" {...a11yHidden(true)}>
				<AppText variant="callout">{K.remind}</AppText>
			</View>
			<View>
				<Switch
					accessibilityLabel={K.remind}
					ios_backgroundColorClassName="accent-foreground/16"
					onValueChange={actions.remind}
					testID="keep-question-remind"
					trackColorOffClassName="accent-foreground/16"
					trackColorOnClassName="accent-accent"
					value={reminder === "on"}
				/>
			</View>
		</View>
	);
}
