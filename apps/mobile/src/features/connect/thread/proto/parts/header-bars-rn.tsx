// PROTOTYPE (throwaway, #1271). The React Native A and B header bars: Android, and iOS
// before 26. header-bars.ios.tsx draws them in SwiftUI glass on iOS 26.
import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { useTokenColor } from "@/lib/use-token-color";
import { XolacerAvatar } from "../../../parts/xolacer-avatar";
import { COUNTERPART } from "../proto-fixtures";
import { Glass } from "./glass";
import { BACK, type BarProps, back, HELP, MORE, noop } from "./header-shared";

export function IMessageBar({ sub, quiet, plain }: BarProps) {
	const pill = plain ? `${COUNTERPART.name} ›` : sub;
	const fg = useTokenColor("foreground");
	const danger = useTokenColor("danger-ink");
	return (
		<>
			<View className="flex-row items-center justify-between px-4">
				<Glass
					className="h-11 flex-row items-center gap-1.5 pr-2.5 pl-3"
					label="Back"
					onPress={back}
					radius={22}
				>
					<Icon color={fg} name={BACK} size={19} weight="semibold" />
					<View className="min-w-[26px] items-center rounded-full bg-foreground/10 px-1.5 py-0.5">
						<AppText
							className="text-[13px]"
							variant="caption"
							weight="semibold"
						>
							3
						</AppText>
					</View>
				</Glass>
				<Glass
					className="h-11 w-11 items-center justify-center"
					label="Get help"
					onPress={noop}
					radius={22}
				>
					<Icon color={danger} name={HELP} size={20} />
				</Glass>
			</View>
			<View
				className="absolute top-0 right-0 left-0 items-center"
				pointerEvents="box-none"
			>
				<XolacerAvatar id={COUNTERPART.id} name={COUNTERPART.name} size={54} />
				<View className="-mt-2.5">
					<Glass
						className="h-7 flex-row items-center px-3"
						label={`${COUNTERPART.name}'s profile`}
						onPress={noop}
						radius={14}
					>
						<AppText
							className="text-[13px]"
							color={quiet ? "muted" : "foreground"}
							variant="caption"
							weight="semibold"
						>
							{pill}
						</AppText>
					</Glass>
				</View>
			</View>
		</>
	);
}

export function WhatsAppBar({ sub }: BarProps) {
	const fg = useTokenColor("foreground");
	const danger = useTokenColor("danger-ink");
	return (
		<View className="flex-row items-center gap-2 px-4">
			<Glass
				className="h-11 w-11 items-center justify-center"
				label="Back"
				onPress={back}
				radius={22}
			>
				<Icon color={fg} name={BACK} size={19} weight="semibold" />
			</Glass>
			<View className="shrink">
				<Glass
					className="h-12 flex-row items-center gap-2.5 pr-4 pl-1.5"
					label={`${COUNTERPART.name}'s profile`}
					onPress={noop}
					radius={24}
				>
					<XolacerAvatar
						id={COUNTERPART.id}
						name={COUNTERPART.name}
						size={36}
					/>
					<View>
						<AppText
							className="text-[16px]"
							numberOfLines={1}
							variant="subhead"
							weight="semibold"
						>
							{COUNTERPART.name}
						</AppText>
						<AppText
							className="text-[12px]"
							color="muted"
							numberOfLines={1}
							variant="caption"
						>
							{sub}
						</AppText>
					</View>
				</Glass>
			</View>
			<View className="flex-1" />
			<Glass className="h-11 flex-row items-center gap-5 px-4" radius={22}>
				<Icon color={danger} name={HELP} size={20} />
				<Icon color={fg} name={MORE} size={20} />
			</Glass>
		</View>
	);
}
