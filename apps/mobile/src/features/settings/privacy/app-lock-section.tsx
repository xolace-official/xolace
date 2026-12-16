import { SettingsCard } from "@/components/settings-kit/parts";
import { PRIVACY_COPY as C } from "@/features/settings/privacy/copy";
import { usePrivacyScreen } from "@/features/settings/privacy/privacy-data";
import { Section } from "@/features/settings/privacy/section";
import { SettingsSwitchRow } from "@/features/settings/settings-switch-row";

/** The app lock on this phone. Once it's on, it can always be turned off. */
export function AppLockSection() {
	const { state, actions } = usePrivacyScreen();
	const { on, available } = state.appLock;
	const cantTurnOn = !on && available !== true;
	const noPasscode = !on && available === false;
	return (
		<Section
			note={noPasscode ? C.appLockUnavailable : C.appLockNote}
			title={C.appLock}
		>
			<SettingsCard>
				<SettingsSwitchRow
					disabled={cantTurnOn}
					label={C.appLockRow}
					onChange={actions.setAppLock}
					value={on}
				/>
			</SettingsCard>
		</Section>
	);
}
