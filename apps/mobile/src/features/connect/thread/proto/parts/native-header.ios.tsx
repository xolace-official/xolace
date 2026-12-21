// PROTOTYPE (throwaway, #1284). D2's header on iOS < 26: iOS 18 Messages' bar. A full-width
// system blur (thread-header.tsx draws it), a plain chevron with the unread count, the
// avatar centred with the name under it, help on the right; no pills, since there's no
// glass to float them on. native-header.tsx is the Android TopAppBar.
import { Pressable, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { useTokenColor } from "@/lib/use-token-color";
import { XolacerAvatar } from "../../../parts/xolacer-avatar";
import { COUNTERPART } from "../proto-fixtures";
import { back, noop } from "./header-shared";

export const NATIVE_BAR_H = 92;
export const NATIVE_BAR_BG = "surface-secondary";

export function NativeBar({ sub }: { sub: string }) {
	const accent = useTokenColor("accent-ink");
	const danger = useTokenColor("danger-ink");
	const muted = useTokenColor("muted");
	return (
		<View className="h-[88px] flex-row items-start justify-between px-2">
			<Pressable
				accessibilityLabel="Back"
				className="h-11 flex-row items-center gap-1 px-2"
				onPress={back}
			>
				<Icon color={accent} name="chevron.left" size={22} weight="semibold" />
				<View className="min-w-[22px] items-center rounded-full bg-accent px-1.5 py-px">
					<AppText
						className="text-[13px]"
						color="accentForeground"
						variant="caption"
						weight="semibold"
					>
						3
					</AppText>
				</View>
			</Pressable>
			<Pressable
				accessibilityLabel={`${COUNTERPART.name}'s profile`}
				className="items-center pt-0.5"
				onPress={noop}
			>
				<XolacerAvatar id={COUNTERPART.id} name={COUNTERPART.name} size={50} />
				<View className="mt-1 flex-row items-center gap-0.5">
					<AppText className="text-[12px]" variant="caption" weight="semibold">
						{COUNTERPART.name}
					</AppText>
					<Icon color={muted} name="chevron.right" size={9} weight="bold" />
				</View>
				{sub.startsWith("Waiting") || sub === "typing…" ? (
					<AppText className="text-[11px]" color="muted" variant="caption">
						{sub}
					</AppText>
				) : null}
			</Pressable>
			<Pressable
				accessibilityLabel="Get help"
				className="h-11 w-11 items-center justify-center"
				onPress={noop}
			>
				<Icon color={danger} name="lifepreserver" size={21} />
			</Pressable>
		</View>
	);
}
