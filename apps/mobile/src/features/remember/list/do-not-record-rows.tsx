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
import type { NeverRow } from "@/features/remember/remember-model";

/** The do-not-record list (#1081): what Xolace won't learn again, each with Clear. */
export function NeverRows({ rows }: { rows: NeverRow[] }) {
	const { state, actions } = useRememberScreen();
	if (rows.length === 0) {
		return null;
	}
	return (
		<View className="mt-7" testID="remember-never">
			<SectionTitle>{C.never.title}</SectionTitle>
			<SettingsCard>
				<Rows>
					{rows.map((row, n) => (
						<View
							className="flex-row items-center gap-3 px-4 py-3"
							key={row.id}
							testID={`remember-never-${n}`}
						>
							<AppText
								className="flex-1 text-[15px] leading-[21px]"
								variant="body"
							>
								{row.text}
							</AppText>
							<Action
								accessibilityLabel={C.a11y.clearNever(row.text)}
								disabled={state.busy}
								label={C.never.clear}
								onPress={() => actions.clearNever(row.id)}
								testID={`remember-never-clear-${n}`}
							/>
						</View>
					))}
				</Rows>
			</SettingsCard>
			<Footnote>{C.never.note}</Footnote>
		</View>
	);
}
