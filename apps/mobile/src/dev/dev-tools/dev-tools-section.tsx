import { View } from "react-native";
import { SectionTitle, SettingsCard } from "@/components/settings-kit/parts";
import { TileRow } from "@/components/settings-kit/tile-row";
import type { IconName } from "@/components/shared/icon";
import { type FollowUpTier, useDevTools } from "@/dev/dev-tools/use-dev-tools";

const I = {
	age: { android: "cake", ios: "birthday.cake" },
	awareness: { android: "event_repeat", ios: "calendar.badge.clock" },
	badge: { android: "military_tech", ios: "medal" },
	bump: { android: "local_fire_department", ios: "flame" },
	deferred: { android: "quiz", ios: "questionmark.bubble" },
	followUp: { android: "notifications_active", ios: "bell.badge" },
	intake: { android: "restart_alt", ios: "figure.walk.arrival" },
	memory: { android: "psychology", ios: "brain" },
	plus: { android: "workspace_premium", ios: "sparkles" },
	reset: { android: "restart_alt", ios: "arrow.counterclockwise" },
	sentry: { android: "bug_report", ios: "ant.circle" },
	states: { android: "view_carousel", ios: "rectangle.stack" },
} as const satisfies Record<string, IconName>;

const FOLLOW_UP_TIERS: readonly FollowUpTier[] = [
	"standard",
	"elevated",
	"acute",
];

/** @public Reached only through the Account route's `__DEV__` require, which knip can't follow. */
export function DevToolsSection() {
	const dev = useDevTools();
	return (
		<View>
			<SectionTitle>Dev tools</SectionTitle>
			<SettingsCard>
				<TileRow
					icon={I.states}
					label="Dev states"
					onPress={dev.openDevStates}
				/>
				<TileRow
					icon={I.bump}
					label="Bump streak +1"
					onPress={() => dev.runStreak("bump")}
				/>
				<TileRow
					icon={I.reset}
					label="Reset streak to day 1"
					onPress={() => dev.runStreak("reset")}
				/>
				<TileRow
					icon={I.awareness}
					label="Reset awareness events"
					onPress={dev.resetAwareness}
				/>
				{FOLLOW_UP_TIERS.map((tier) => (
					<TileRow
						icon={I.followUp}
						key={tier}
						label={`Seed follow-up · ${tier}`}
						onPress={() => dev.seedFollowUp(tier)}
						testID={`dev-seed-follow-up-${tier}`}
					/>
				))}
				<TileRow
					icon={I.followUp}
					label="Seed follow-up · about a tool"
					onPress={dev.seedToolCheckIn}
					testID="dev-seed-follow-up-tool"
				/>
				<TileRow
					icon={I.followUp}
					label="Seed follow-up · offers a kit item"
					onPress={dev.seedKitOffer}
					testID="dev-seed-follow-up-kit-offer"
				/>
				<TileRow
					icon={I.followUp}
					label="Bring back the kit item's check-in"
					onPress={dev.bringBackKitOffer}
					testID="dev-bring-back-kit-offer"
				/>
				<TileRow
					icon={I.followUp}
					label="Seed follow-up · about a passed event"
					onPress={dev.seedEventCheckIn}
					testID="dev-seed-follow-up-event"
				/>
				<TileRow
					icon={I.followUp}
					label="Seed follow-up · a moment's check-in"
					onPress={dev.seedMomentCheckIn}
					testID="dev-seed-follow-up-moment"
				/>
				<TileRow
					icon={I.followUp}
					label="Seed follow-up · a moment's, offers a kit item"
					onPress={dev.seedMomentKitOffer}
					testID="dev-seed-follow-up-moment-kit-offer"
				/>
				<TileRow
					icon={I.followUp}
					label="Open a check-in answered on Telegram"
					onPress={dev.seedAnsweredCheckIn}
					testID="dev-seed-follow-up-answered"
				/>
				<TileRow
					icon={I.memory}
					label="Seed tools that keep helping"
					onPress={dev.seedHelpingTools}
					testID="dev-seed-helping-tools"
				/>
				<TileRow
					icon={I.memory}
					label="Seed memory items"
					onPress={dev.seedMemory}
					testID="dev-seed-memory"
				/>
				<TileRow
					icon={I.intake}
					label="Replay intake"
					onPress={dev.replayIntake}
				/>
				<TileRow
					icon={I.deferred}
					label="Replay deferred questions"
					onPress={dev.replayDeferred}
				/>
				<TileRow
					icon={I.age}
					label="Clear date of birth"
					onPress={dev.clearAgeGate}
				/>
				<TileRow
					icon={I.badge}
					label="Replay badge unlock"
					onPress={dev.replayBadge}
				/>
				<TileRow
					icon={I.sentry}
					label="Send Sentry test error"
					last
					onPress={dev.sentryTest}
				/>
			</SettingsCard>
		</View>
	);
}
