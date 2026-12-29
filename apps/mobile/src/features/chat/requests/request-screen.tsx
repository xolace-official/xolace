import CloseIcon from "@expo/material-symbols/close.xml";
import { Stack } from "expo-router";
import { ActivityIndicator, ScrollView, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { GlassButton } from "@/components/shared/glass-button";
import { Icon, type IconName } from "@/components/shared/icon";
import { Loading } from "@/components/shared/loading";
import { cn } from "@/lib/cn";
import { useHeaderOptions } from "@/lib/header-options";
import { useTokenColor } from "@/lib/use-token-color";
import { Against } from "../against";
import { offIn } from "../chat-model";
import { COPY, type Tip } from "../copy";
import { OffPage } from "../off-page";
import { PersonAvatar } from "../person-avatar";
import { type RequestScreenData, useRequestScreen } from "./request-data";

const AVATAR = 72;
const IOS = process.env.EXPO_OS === "ios";
const TEXT = COPY.requests;
const TIPS: ({ icon: IconName } & Tip)[] = [
	{ icon: { android: "hearing", ios: "ear" }, ...TEXT.tips.listen },
	{ icon: { android: "lock", ios: "lock.shield" }, ...TEXT.tips.private },
	{
		icon: { android: "medical_services", ios: "cross.case" },
		...TEXT.tips.harm,
	},
];

/** A request to a Xolacer, over whatever they were on: who asks, and their answer. */
export function RequestScreen() {
	const { actions, state } = useRequestScreen();
	const off = offIn(state);
	return (
		<>
			<Stack.Screen options={{ ...useHeaderOptions("small"), title: "" }} />
			<Stack.Toolbar placement="left">
				<Stack.Toolbar.Button
					accessibilityLabel={TEXT.close}
					icon={IOS ? "xmark" : CloseIcon}
					onPress={actions.close}
				/>
			</Stack.Toolbar>
			{off ? (
				<OffPage
					off={off}
					onEmail={actions.emailSupport}
					onHelp={actions.openHelp}
				/>
			) : (
				<ScrollView
					className="flex-1 bg-background"
					contentContainerClassName="grow gap-6 px-gutter pt-4 pb-safe-offset-8"
					contentInsetAdjustmentBehavior="automatic"
				>
					{state.phase === "ready" ? <Ready {...state} /> : null}
					{state.phase === "gone" ? <Gone /> : null}
					{state.phase === "loading" ? (
						<Loading>
							<ActivityIndicator accessibilityLabel={COPY.loading} />
						</Loading>
					) : null}
				</ScrollView>
			)}
		</>
	);
}

type ReadyState = Extract<RequestScreenData["state"], { phase: "ready" }>;

function Ready({ answering, needs, request }: ReadyState) {
	const { actions } = useRequestScreen();
	const { again, avatarUrl, from, left, name } = request;
	return (
		<>
			<View className="items-center gap-3">
				<PersonAvatar name={name} photoUrl={avatarUrl} size={AVATAR} />
				<View className="items-center gap-1">
					<AppText accessibilityRole="header" center variant="headline">
						{TEXT.title(name)}
					</AppText>
					<AppText
						accessibilityLabel={`${from}. ${left.spoken}`}
						center
						color="muted"
						variant="detail"
					>
						{from} · {left.text}
					</AppText>
				</View>
				{again ? (
					<AppText center variant="detail">
						{TEXT.again}
					</AppText>
				) : null}
				<AppText center color="muted" variant="caption">
					{TEXT.unseen}
				</AppText>
			</View>
			<Tips />
			<Answers answering={answering} needs={needs} />
			<Against
				blocking={answering === "block"}
				busy={answering !== undefined}
				name={name}
				needs={needs}
				onBlock={actions.block}
				onReport={actions.report}
			/>
		</>
	);
}

function Tips() {
	const accent = useTokenColor("accent-ink");
	return (
		<View className="gap-3 rounded-card bg-surface-secondary p-4">
			<AppText accessibilityRole="header" variant="subhead" weight="semibold">
				{TEXT.tips.title}
			</AppText>
			{TIPS.map(({ icon, spoken, text }) => (
				<View className="flex-row gap-3" key={text}>
					<View className="w-6 items-center pt-0.5">
						<Icon color={accent} name={icon} size={18} />
					</View>
					<AppText
						accessibilityLabel={spoken}
						className="flex-1"
						variant="callout"
					>
						{text}
					</AppText>
				</View>
			))}
		</View>
	);
}

function Answers({
	answering,
	needs,
}: Pick<ReadyState, "answering" | "needs">) {
	const { actions } = useRequestScreen();
	const spinner = useTokenColor("accent-foreground");
	const off = needs !== undefined || answering !== undefined;
	return (
		<View className="gap-3">
			<GlassButton
				accessibilityHint={needs}
				accessibilityLabel={TEXT.accept}
				accessibilityState={{ busy: answering === "accept", disabled: off }}
				className={cn(
					"min-h-13 items-center justify-center px-6 py-2",
					needs && "opacity-50"
				)}
				disabled={off}
				fill="accent"
				onPress={actions.accept}
				testID="request-accept"
			>
				{answering === "accept" ? (
					<ActivityIndicator color={spinner} />
				) : (
					<AppText color="accentForeground" variant="body" weight="semibold">
						{TEXT.accept}
					</AppText>
				)}
			</GlassButton>
			<GlassButton
				accessibilityHint={needs}
				// Android says only "busy" of one without it, for as long as it is.
				accessibilityLabel={TEXT.decline}
				accessibilityState={{ busy: answering === "decline", disabled: off }}
				className={cn(
					"min-h-13 items-center justify-center px-6 py-2",
					off && "opacity-50"
				)}
				disabled={off}
				fill="secondary"
				onPress={actions.decline}
				testID="request-decline"
			>
				<AppText variant="body" weight="semibold">
					{TEXT.decline}
				</AppText>
			</GlassButton>
			{needs ? (
				<AppText center color="muted" variant="detail">
					{needs}
				</AppText>
			) : null}
		</View>
	);
}

/** Also what the card turns into under their eyes, when it lapses or is answered elsewhere. */
function Gone() {
	const { body, title } = TEXT.gone;
	return (
		<View className="grow items-center justify-center gap-1.5 px-6 pb-16">
			<AppText accessibilityRole="header" center variant="headline">
				{title}
			</AppText>
			<AppText center color="muted" variant="callout">
				{body}
			</AppText>
		</View>
	);
}
