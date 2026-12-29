import type { ReactNode } from "react";
import { ScrollView, View } from "react-native";
import {
	Footnote,
	Hairline,
	SectionTitle,
	SettingsCard,
} from "@/components/settings-kit/parts";
import { TileRow } from "@/components/settings-kit/tile-row";
import { ConfirmationDialog } from "@/components/shared/confirmation-dialog";
import { BlockedBanner } from "@/features/settings/notifications/blocked/blocked-banner";
import {
	NOTIFY_COPY as C,
	NOTIFY_ICONS,
} from "@/features/settings/notifications/copy";
import { DailyQuoteSection } from "@/features/settings/notifications/daily-quote/daily-quote-section";
import { LockCard } from "@/features/settings/notifications/lock/lock-card";
import { useNotificationsScreen } from "@/features/settings/notifications/notifications-data";
import {
	chatNote,
	lockSample,
	quietNote,
	reachOf,
} from "@/features/settings/notifications/notifications-model";
import { PreviewRows } from "@/features/settings/notifications/previews/preview-rows";
import {
	type QuietEnd,
	QuietHours,
} from "@/features/settings/notifications/quiet/quiet-hours";
import { ReachPills } from "@/features/settings/notifications/reach/reach-pills";
import { SettingsSwitchRow } from "@/features/settings/settings-switch-row";

function Section({
	title,
	note,
	children,
}: {
	title: string;
	note?: string | null;
	children: ReactNode;
}) {
	return (
		<View className="mt-7">
			<SectionTitle>{title}</SectionTitle>
			{children}
			{note ? <Footnote>{note}</Footnote> : null}
		</View>
	);
}

export function NotificationsScreen({
	initialOpen = null,
}: {
	initialOpen?: QuietEnd | null;
}) {
	const { state, actions } = useNotificationsScreen();
	const reach = reachOf(state.reach);
	return (
		<>
			<ScrollView
				className="bg-background"
				contentContainerClassName="pt-1 pb-10"
				contentInsetAdjustmentBehavior="automatic"
			>
				{state.blocked ? (
					<BlockedBanner onOpenSettings={actions.openSettings} />
				) : null}
				<LockCard sample={lockSample(state)} />
				<Section note={C.remindersNote} title={C.reminders}>
					<SettingsCard>
						<SettingsSwitchRow
							disabled={state.blocked}
							label={C.remindersRow}
							onChange={actions.setReminders}
							value={state.reminders}
						/>
					</SettingsCard>
				</Section>
				{state.reachMeOn ? (
					<Section title={C.checkIns}>
						<SettingsCard>
							<TileRow
								icon={NOTIFY_ICONS.reachMeOn}
								label={C.reachRow}
								last
								onPress={actions.openReachMeOn}
								value={state.reachMeOn.value}
							/>
						</SettingsCard>
					</Section>
				) : null}
				{state.reminders ? (
					<>
						<Section note={reach.desc} title={C.reach}>
							<ReachPills onPick={actions.setReach} value={state.reach} />
						</Section>
						<Section note={quietNote(state.quiet)} title={C.quiet}>
							<SettingsCard>
								<View>
									<SettingsSwitchRow
										label={C.quiet}
										onChange={actions.setQuiet}
										value={state.quiet !== null}
									/>
									{state.quiet ? <Hairline /> : null}
								</View>
								{state.quiet ? (
									<QuietHours
										initialOpen={initialOpen}
										onPick={actions.setQuietHour}
										quiet={state.quiet}
									/>
								) : null}
							</SettingsCard>
						</Section>
					</>
				) : null}
				<DailyQuoteSection />
				<Section note={chatNote()} title={C.conversations}>
					<SettingsCard>
						<SettingsSwitchRow
							disabled={state.blocked}
							label={C.chatRow}
							onChange={actions.setChat}
							value={state.chat}
						/>
					</SettingsCard>
				</Section>
				{state.chatPreviews ? (
					<Section
						note={state.chatPreviewsNeed ?? state.chatPreviewsNote}
						title={C.chatPreviews}
					>
						<PreviewRows
							disabled={state.chatPreviewsNeed !== undefined}
							onPick={actions.setChatPreviews}
							value={state.chatPreviews}
						/>
					</Section>
				) : null}
				<Section note={C.lettersNote} title={C.letters}>
					<SettingsCard>
						<SettingsSwitchRow
							disabled={state.blocked || state.letters === null}
							label={C.lettersRow}
							onChange={actions.setLetters}
							value={state.letters ?? false}
						/>
					</SettingsCard>
				</Section>
				<Section note={C.giftsNote} title={C.gifts}>
					<SettingsCard>
						<SettingsSwitchRow
							disabled={state.blocked || state.gifts === null}
							label={C.giftsRow}
							onChange={actions.setGifts}
							value={state.gifts ?? false}
						/>
					</SettingsCard>
				</Section>
				<Section note={C.piecesNote} title={C.pieces}>
					<SettingsCard>
						<SettingsSwitchRow
							disabled={state.blocked || state.pieces === null}
							label={C.piecesRow}
							onChange={actions.setPieces}
							value={state.pieces ?? false}
						/>
					</SettingsCard>
				</Section>
			</ScrollView>
			<ConfirmationDialog
				confirmLabel={C.alert.ok}
				description={C.alert.body}
				isOpen={state.alertOpen}
				onConfirm={actions.openSettings}
				onOpenChange={(open) => {
					if (!open) {
						actions.closeAlert();
					}
				}}
				title={C.alert.title}
			/>
		</>
	);
}
