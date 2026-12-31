import { Switch, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { GlassButton } from "@/components/shared/glass-button";
import { Icon } from "@/components/shared/icon";
import { useTokenColor } from "@/lib/use-token-color";
import { a11yHidden } from "@/lib/utils";
import { COPY } from "../copy";
import { useSessionEnd } from "../session-end-data";

const K = COPY.keep;
/** Set off by a line from the "Kept" words above, whichever way it reads. */
const PART = "border-separator border-t pt-3";
const ROW = "min-h-11 flex-row items-center gap-3";
const BELL_OFF = { android: "notifications_off", ios: "bell.slash" } as const;

/** One reminder of the question they just kept, off unless they turn it on. */
export function KeepReminder() {
	const { actions, state } = useSessionEnd();
	const reminder = state.question?.reminder;
	if (!reminder) {
		return null;
	}
	if (reminder === "out-of-reach") {
		return <OutOfReach />;
	}
	return (
		<View className={`${PART} ${ROW}`}>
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

function OutOfReach() {
	const { actions } = useSessionEnd();
	const muted = useTokenColor("muted");
	return (
		<View className={`${PART} gap-2`} testID="keep-question-unreachable">
			<View className={ROW}>
				<Icon color={muted} name={BELL_OFF} />
				<AppText className="flex-1" variant="callout">
					{K.unreachable}
				</AppText>
			</View>
			<GlassButton
				className="min-h-11 items-center justify-center self-start px-5 py-2"
				fill="secondary"
				onPress={actions.openReminderSettings}
				testID="keep-question-reminder-settings"
			>
				<AppText variant="callout" weight="semibold">
					{K.reminderSettings}
				</AppText>
			</GlassButton>
		</View>
	);
}
