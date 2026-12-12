import { View } from "react-native";
import {
	Footnote,
	Rows,
	SectionTitle,
	SettingsCard,
} from "@/components/settings-kit/parts";
import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import { REMEMBER_COPY as C } from "@/features/remember/copy";
import { useRememberScreen } from "@/features/remember/remember-data";
import type { ForgottenRow } from "@/features/remember/remember-model";
import { playSoftPress } from "@/lib/haptics";

/** Forgets still inside their seven days, each with its own Undo. */
export function ForgottenRows({ rows }: { rows: ForgottenRow[] }) {
	const { state, actions } = useRememberScreen();
	if (rows.length === 0) {
		return null;
	}
	return (
		<View className="mt-7">
			<SectionTitle>{C.forgotten.title}</SectionTitle>
			<SettingsCard>
				<Rows>
					{rows.map((row) => (
						<View
							accessibilityLabel={C.a11y.forgotten(row.text, row.daysLeft)}
							className="flex-row items-center gap-3 px-4 py-3"
							key={row.id}
							testID="remember-forgotten"
						>
							<View className="flex-1">
								<AppText
									className="text-[15px] text-foreground/50 leading-[21px] line-through"
									variant="body"
								>
									{row.text}
								</AppText>
								<AppText
									className="mt-1 text-[12.5px] text-foreground/50 leading-4"
									variant="footnote"
								>
									{row.daysLeft}
								</AppText>
							</View>
							<PressScale
								accessibilityRole="button"
								className="h-9 justify-center rounded-[18px] bg-accent-wash px-3.5"
								disabled={state.busy}
								haptic={playSoftPress}
								onPress={() => actions.undo(row.id)}
								testID="remember-undo"
							>
								<AppText
									className="text-[14px] text-accent"
									variant="callout"
									weight="semibold"
								>
									{C.actions.undo}
								</AppText>
							</PressScale>
						</View>
					))}
				</Rows>
			</SettingsCard>
			<Footnote>{C.forgotten.note}</Footnote>
		</View>
	);
}
