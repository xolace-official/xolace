import { View } from "react-native";
import { Rows, SettingsCard } from "@/components/settings-kit/parts";
import { LABEL, ROW_TALL } from "@/components/settings-kit/settings-layout";
import { TintPress } from "@/components/settings-kit/tint-press";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import {
	NOTIFY_COPY as C,
	CHAT_PREVIEWS,
	type ChatPreviews,
	NOTIFY_ICONS,
} from "@/features/settings/notifications/copy";
import { tap } from "@/lib/haptics";
import { useTokenColors } from "@/lib/use-token-color";

const CHECK_GLYPH = 15;

export function PreviewRows({
	disabled,
	value,
	onPick,
}: {
	disabled: boolean;
	value: ChatPreviews;
	onPick: (previews: ChatPreviews) => void;
}) {
	const [accent] = useTokenColors(["accent"]);
	return (
		<SettingsCard>
			<View
				accessibilityLabel={C.chatPreviews}
				accessibilityRole="radiogroup"
				className={disabled ? "opacity-45" : "opacity-100"}
			>
				<Rows>
					{CHAT_PREVIEWS.map(({ id, label, sub }) => {
						const on = id === value;
						return (
							<TintPress
								accessibilityLabel={`${label}, ${sub}`}
								accessibilityRole="radio"
								accessibilityState={{ checked: on, disabled }}
								className={ROW_TALL}
								disabled={disabled}
								key={id}
								onPress={() => {
									// Also on the one that looks chosen: they may be taking back another still being saved.
									tap();
									onPick(id);
								}}
							>
								<View className="flex-1 gap-px">
									<AppText className={LABEL} variant="body">
										{label}
									</AppText>
									<AppText
										className="text-[13px] text-foreground/52 leading-[18px]"
										variant="body"
									>
										{sub}
									</AppText>
								</View>
								<View className={on ? "opacity-100" : "opacity-0"}>
									<Icon
										color={accent}
										name={NOTIFY_ICONS.check}
										size={CHECK_GLYPH}
										weight="semibold"
									/>
								</View>
							</TintPress>
						);
					})}
				</Rows>
			</View>
		</SettingsCard>
	);
}
