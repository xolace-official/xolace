import { View } from "react-native";
import {
	Footnote,
	Rows,
	SectionTitle,
	SettingsCard,
} from "@/components/settings-kit/parts";
import { AppText } from "@/components/shared/app-text";
import { REMEMBER_COPY as C } from "@/features/remember/copy";
import { Action } from "@/features/remember/list/action";
import { useRememberScreen } from "@/features/remember/remember-data";
import type { DoNotRecordRow } from "@/features/remember/remember-model";

/** The do-not-record list (#1081): what Xolace won't learn again, each with Clear. */
export function DoNotRecordRows({ rows }: { rows: DoNotRecordRow[] }) {
	const { state, actions } = useRememberScreen();
	if (rows.length === 0) {
		return null;
	}
	return (
		<View className="mt-7" testID="remember-do-not-record">
			<SectionTitle>{C.doNotRecord.title}</SectionTitle>
			<SettingsCard>
				<Rows>
					{rows.map((row, n) => (
						<View
							className="flex-row items-center gap-3 px-4 py-3"
							key={row.id}
							testID={`remember-do-not-record-${n}`}
						>
							<AppText
								className="flex-1 text-[15px] leading-[21px]"
								variant="body"
							>
								{row.text}
							</AppText>
							<Action
								accessibilityLabel={C.a11y.clearDoNotRecord(row.text)}
								disabled={state.busy}
								label={C.doNotRecord.clear}
								onPress={() => actions.clearDoNotRecord(row.id)}
								testID={`remember-do-not-record-clear-${n}`}
							/>
						</View>
					))}
				</Rows>
			</SettingsCard>
			<Footnote>{C.doNotRecord.note}</Footnote>
		</View>
	);
}
