import { Switch, View } from "react-native";
import { LABEL, ROW } from "@/components/settings-kit/settings-layout";
import { AppText } from "@/components/shared/app-text";
import { a11yHidden } from "@/lib/utils";

export function SwitchRow({
	label,
	value,
	onChange,
	disabled = false,
	a11y,
	note,
}: {
	label: string;
	value: boolean;
	onChange: (v: boolean) => void;
	disabled?: boolean;
	a11y?: string;
	/** Under the label: why it is greyed. */
	note?: string;
}) {
	return (
		<View className={ROW}>
			<View className="flex-1" {...a11yHidden(true)}>
				<AppText className={LABEL} variant="body">
					{label}
				</AppText>
				{note ? (
					<AppText color="muted" variant="footnote">
						{note}
					</AppText>
				) : null}
			</View>
			<View className={disabled ? "opacity-45" : "opacity-100"}>
				<Switch
					accessibilityLabel={[a11y ?? label, note].filter(Boolean).join(". ")}
					disabled={disabled}
					ios_backgroundColorClassName="accent-foreground/16"
					onValueChange={onChange}
					trackColorOffClassName="accent-foreground/16"
					trackColorOnClassName="accent-accent"
					value={value}
				/>
			</View>
		</View>
	);
}
