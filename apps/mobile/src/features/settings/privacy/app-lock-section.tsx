import { View } from "react-native";
import { Label, Rows, SettingsCard } from "@/components/settings-kit/parts";
import { ROW_TALL } from "@/components/settings-kit/settings-layout";
import { TintPress } from "@/components/settings-kit/tint-press";
import { Icon } from "@/components/shared/icon";
import {
	PRIVACY_COPY as C,
	PRIVACY_ICONS as I,
} from "@/features/settings/privacy/copy";
import { usePrivacyScreen } from "@/features/settings/privacy/privacy-data";
import { appLockSection } from "@/features/settings/privacy/privacy-model";
import { Section } from "@/features/settings/privacy/section";
import { SettingsSwitchRow } from "@/features/settings/settings-switch-row";
import { NO_AUTOCAPTURE } from "@/lib/no-autocapture";
import { useTokenColor } from "@/lib/use-token-color";

const CHECK_GLYPH = 15;

/** The app lock on this phone, and while it's on, how long until it locks again. */
export function AppLockSection() {
	const { state, actions } = usePrivacyScreen();
	const accent = useTokenColor("accent");
	const section = appLockSection(state.appLock);
	return (
		<>
			<Section note={section.note} title={C.appLock}>
				<SettingsCard>
					<SettingsSwitchRow
						disabled={section.switchDisabled}
						label={C.appLockRow}
						onChange={actions.setAppLock}
						value={state.appLock.on}
					/>
				</SettingsCard>
			</Section>
			{section.timeouts ? (
				<Section title={C.appLockTimeout}>
					<SettingsCard>
						{/* app_lock_timeout_changed says what changed; a tap alone can change nothing. */}
						<View
							accessibilityLabel={C.appLockTimeout}
							accessibilityRole="radiogroup"
							{...NO_AUTOCAPTURE}
						>
							<Rows>
								{section.timeouts.map((t) => (
									<TintPress
										accessibilityLabel={t.label}
										accessibilityRole="radio"
										accessibilityState={{ checked: t.checked }}
										className={ROW_TALL}
										key={t.id}
										onPress={() => actions.pickAppLockTimeout(t.id)}
										testID={`app-lock-timeout-${t.id}`}
									>
										<Label>{t.label}</Label>
										{t.checked ? (
											<Icon
												color={accent}
												name={I.check}
												size={CHECK_GLYPH}
												weight="semibold"
											/>
										) : null}
									</TintPress>
								))}
							</Rows>
						</View>
					</SettingsCard>
				</Section>
			) : null}
		</>
	);
}
