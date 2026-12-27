import { ActivityIndicator, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { GlassButton } from "@/components/shared/glass-button";
import { PressScale } from "@/components/shared/press-scale";
import { cn } from "@/lib/cn";
import { tap } from "@/lib/haptics";
import { useTokenColor } from "@/lib/use-token-color";
import type { Closed } from "../../chat-model";
import { COPY } from "../../copy";
import { inField } from "../../outbox/drafts";
import { useThreadScreen } from "../thread-data";
import { Fade } from "./fade";

/** Where the composer would be, when they can't send: why, and the way back when there is one. */
export function ClosedNote({
	closed: { canPickUp, ended, text, title },
	onHeight,
	rest,
}: {
	closed: Closed;
	onHeight: (height: number) => void;
	/** The space under it. */
	rest: number;
}) {
	return (
		<View
			className="px-gutter pt-3"
			onLayout={(event) => onHeight(event.nativeEvent.layout.height)}
			style={{ paddingBottom: rest }}
		>
			<Fade underText />
			<View className="min-h-11 items-center justify-center gap-0.5">
				{title ? (
					<AppText center testID="chat-closed-title" weight="semibold">
						{title}
					</AppText>
				) : null}
				<AppText center color="muted" testID="chat-closed" variant="footnote">
					{text}
				</AppText>
				{canPickUp ? <PickUp /> : null}
				{ended ? <CopyDraft /> : null}
			</View>
		</View>
	);
}

function PickUp() {
	const {
		actions,
		state: { needs, pickingUp },
	} = useThreadScreen();
	const spinner = useTokenColor("accent-foreground");
	const off = needs !== undefined || pickingUp;
	return (
		<>
			<GlassButton
				accessibilityHint={needs}
				accessibilityLabel={COPY.composer.pickUp}
				accessibilityState={{ busy: pickingUp, disabled: off }}
				className={cn(
					"mt-2.5 min-h-11 items-center justify-center px-6 py-2",
					needs && "opacity-50"
				)}
				disabled={off}
				fill="accent"
				haptic={tap}
				onPress={actions.pickUp}
				testID="chat-pick-up"
			>
				{pickingUp ? (
					<ActivityIndicator color={spinner} />
				) : (
					<AppText color="accentForeground" variant="callout" weight="semibold">
						{COPY.composer.pickUp}
					</AppText>
				)}
			</GlassButton>
			{needs ? (
				<AppText center className="mt-1" color="muted" variant="caption">
					{needs}
				</AppText>
			) : null}
		</>
	);
}

/** What they were writing as it ended has nowhere to go, but it is theirs. */
function CopyDraft() {
	const { actions } = useThreadScreen();
	const words = inField(actions.draft()).text.trim();
	return words ? (
		<PressScale
			accessibilityRole="button"
			className="min-h-11 justify-center px-3"
			haptic={tap}
			onPress={() => actions.copy(words)}
			testID="chat-copy-draft"
		>
			<AppText color="accentInk" variant="footnote" weight="semibold">
				{COPY.composer.endedDraft}
			</AppText>
		</PressScale>
	) : null;
}
