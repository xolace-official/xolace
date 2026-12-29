import { useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { GlassButton } from "@/components/shared/glass-button";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { cn } from "@/lib/cn";
import { tap } from "@/lib/haptics";
import { useTokenColor } from "@/lib/use-token-color";
import type { Closed } from "../../chat-model";
import { COPY } from "../../copy";
import { dropWords, unsentWords } from "../../outbox/drafts";
import { useThreadScreen } from "../thread-data";
import { Fade } from "./fade";

const LOCK = { android: "lock", ios: "lock.fill" } as const;

/** Where the composer would be, when they can't send: why, and the way back when there is one. */
export function ClosedNote({
	closed: { canPickUp, ended, locked, spoken, text, title },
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
					<AppText
						center
						testID="chat-closed-title"
						variant="body"
						weight="semibold"
					>
						{title}
					</AppText>
				) : null}
				{text ? (
					<View className="flex-row items-center gap-1.5">
						{locked ? <Lock /> : null}
						<AppText
							accessibilityLabel={spoken}
							center
							className="shrink"
							color="muted"
							testID="chat-closed"
							variant="footnote"
						>
							{text}
						</AppText>
					</View>
				) : null}
				{canPickUp ? <PickUp /> : null}
				{ended ? <LeftDraft /> : null}
			</View>
		</View>
	);
}

function Lock() {
	return <Icon color={useTokenColor("muted")} name={LOCK} size={13} />;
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
				// No `py`: a glass button whose content isn't shorter than its `min-h` fills the screen,
				// and at the largest text it wouldn't be.
				className={cn(
					"mt-2.5 min-h-11 items-center justify-center px-6",
					needs && "opacity-50"
				)}
				disabled={off}
				fill="accent"
				haptic={tap}
				onPress={actions.pickUp}
				testID="chat-pick-up"
			>
				{/* Under the spinner too, so that the button keeps its width. */}
				<AppText
					className={pickingUp ? "opacity-0" : undefined}
					color="accentForeground"
					variant="callout"
					weight="semibold"
				>
					{COPY.composer.pickUp}
				</AppText>
				{pickingUp ? (
					<ActivityIndicator className="absolute" color={spinner} />
				) : null}
			</GlassButton>
			{needs ? (
				<AppText center className="mt-1" color="muted" variant="caption">
					{needs}
				</AppText>
			) : null}
		</>
	);
}

/** What they were writing as it ended has nowhere to go, but it is theirs: to keep, or let go. */
function LeftDraft() {
	const { actions } = useThreadScreen();
	// The draft isn't state (`actions.draft`), so this says that it went.
	const [deleted, setDeleted] = useState(false);
	const words = deleted ? "" : unsentWords(actions.draft());
	return words ? (
		<View className="flex-row flex-wrap justify-center">
			<DraftAction
				label={COPY.composer.endedDraft}
				onPress={() => actions.copy(words)}
				testID="chat-copy-draft"
			/>
			<DraftAction
				label={COPY.composer.endedDraftDelete}
				onPress={() => {
					actions.changeDraft(dropWords);
					setDeleted(true);
				}}
				testID="chat-delete-draft"
			/>
		</View>
	) : null;
}

function DraftAction({
	label,
	onPress,
	testID,
}: {
	label: string;
	onPress: () => void;
	testID: string;
}) {
	return (
		<PressScale
			accessibilityRole="button"
			className="min-h-11 justify-center px-3"
			haptic={tap}
			onPress={onPress}
			testID={testID}
		>
			<AppText color="accentInk" variant="footnote" weight="semibold">
				{label}
			</AppText>
		</PressScale>
	);
}
