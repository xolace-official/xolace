import { useRef } from "react";
import { ScrollView, type ScrollViewInstance } from "react-native";
import { Rows, SettingsCard } from "@/components/settings-kit/parts";
import { TileRow } from "@/components/settings-kit/tile-row";
import { LegalBottomSheet } from "@/components/shared/legal-bottom-sheet";
import { PRIVACY_POLICY } from "@/components/shared/legal-content";
import { AppLockSection } from "@/features/settings/privacy/app-lock-section";
import {
	PRIVACY_COPY as C,
	PRIVACY_ICONS as I,
} from "@/features/settings/privacy/copy";
import { KeepCard } from "@/features/settings/privacy/keep/keep-card";
import { KeepSessions } from "@/features/settings/privacy/keeping/keep-sessions";
import { usePrivacyScreen } from "@/features/settings/privacy/privacy-data";
import {
	keepCard,
	memoryNote,
	shownRetention,
	suggestSection,
} from "@/features/settings/privacy/privacy-model";
import { Section } from "@/features/settings/privacy/section";
import { SettingsSwitchRow } from "@/features/settings/settings-switch-row";

export function PrivacyScreen({
	scrolledToEnd = false,
}: {
	scrolledToEnd?: boolean;
}) {
	const { state, actions } = usePrivacyScreen();
	const scroll = useRef<ScrollViewInstance>(null);
	const suggest = suggestSection(state);
	const card = keepCard({
		memory: state.memory,
		retention: shownRetention(state.retention, state.pending),
		share: state.share,
	});
	return (
		<>
			<ScrollView
				className="bg-background"
				contentContainerClassName="pt-1 pb-10"
				contentInsetAdjustmentBehavior="automatic"
				onContentSizeChange={() => {
					if (scrolledToEnd) {
						scroll.current?.scrollToEnd({ animated: false });
					}
				}}
				ref={scroll}
			>
				<KeepCard card={card} />
				<AppLockSection />
				<Section note={memoryNote(state.holdsKits)} title={C.memory}>
					<SettingsCard>
						<Rows>
							<SettingsSwitchRow
								label={C.memoryRow}
								onChange={actions.setMemory}
								value={state.memory}
							/>
							<TileRow
								label={C.remember}
								last
								onPress={actions.openRemember}
								testID="privacy-remember-row"
								value={
									state.guessesToCheck
										? C.rememberWaiting(state.guessesToCheck)
										: undefined
								}
							/>
						</Rows>
					</SettingsCard>
				</Section>
				{suggest ? (
					<Section note={suggest.note} title={C.suggest}>
						<SettingsCard>
							<SettingsSwitchRow
								disabled={suggest.disabled}
								label={C.suggestRow}
								onChange={actions.setSuggestFromKits}
								value={suggest.on}
							/>
						</SettingsCard>
					</Section>
				) : null}
				<Section note={C.shareNote} title={C.sharing}>
					<SettingsCard>
						<SettingsSwitchRow
							label={C.shareRow}
							onChange={actions.setShare}
							value={state.share}
						/>
					</SettingsCard>
				</Section>
				<Section note={C.lettersNote} title={C.letters}>
					<SettingsCard>
						<SettingsSwitchRow
							disabled={state.receiveLetters === null}
							label={C.lettersRow}
							onChange={actions.setReceiveLetters}
							value={state.receiveLetters ?? false}
						/>
					</SettingsCard>
				</Section>
				{state.readReceipts ? (
					<Section note={C.chatNote} title={C.chat}>
						<SettingsCard>
							<SettingsSwitchRow
								disabled={state.readReceipts.disabled}
								label={C.chatRow}
								note={state.readReceipts.needs}
								onChange={actions.setReadReceipts}
								value={state.readReceipts.on}
							/>
						</SettingsCard>
					</Section>
				) : null}
				<Section note={C.keepNote} title={C.keep}>
					<KeepSessions />
				</Section>
				<Section title={C.yourData}>
					<SettingsCard>
						<TileRow
							a11y={C.outside(`${C.copy}, ${C.copyValue}`)}
							icon={I.copy}
							label={C.copy}
							onPress={actions.openCopy}
							trail="out"
							value={C.copyValue}
						/>
						<TileRow
							icon={I.policy}
							label={C.policy}
							last
							onPress={actions.openPolicy}
						/>
					</SettingsCard>
				</Section>
				<Section note={C.deleteNote} title={C.delete}>
					<SettingsCard>
						<TileRow
							danger
							icon={I.deleteData}
							label={C.deleteData}
							onPress={() => actions.openDelete("data")}
						/>
						<TileRow
							danger
							icon={I.deleteAccount}
							label={C.deleteAccount}
							last
							onPress={() => actions.openDelete("account")}
						/>
					</SettingsCard>
				</Section>
			</ScrollView>
			<LegalBottomSheet
				document={state.policyOpen ? PRIVACY_POLICY : null}
				onClose={actions.closePolicy}
			/>
		</>
	);
}
