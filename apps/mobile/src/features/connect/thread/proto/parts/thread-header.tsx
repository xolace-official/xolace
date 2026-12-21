// PROTOTYPE (throwaway, #1271). A floating glass header over a fade of the page, as
// iOS 26 Messages and WhatsApp draw theirs (the screenshots on #1271), not a native bar:
// - iMessage: a back pill with the unread count, a big centred avatar with a glass name
//   pill tucked under it, one glass circle on the right.
// - WhatsApp (B): back circle, a glass pill with avatar + name + status, a two-icon capsule.
// - Calm: back circle, a centred name pill with the status under the name, one circle.
// Offline, the status line reads "Waiting for network…" (#1268).
import { Stack } from "expo-router";
import type { ReactNode } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { LinearGradient } from "@/components/shared/styled";
import { useTokenColor } from "@/lib/use-token-color";
import { useProto } from "../proto-context";
import { COUNTERPART } from "../proto-fixtures";
import { chromeOf, type Variant } from "../use-proto-thread";
import { Glass } from "./glass";
import { IMessageBar, WhatsAppBar } from "./header-bars";
import { BACK, back, HELP, noop } from "./header-shared";

/** How far the list starts below the top of the screen. */
export function headerHeight(variant: Variant, top: number): number {
	return top + (chromeOf(variant) === "imessage" ? 100 : 60);
}

function status(offline: boolean, typing: boolean): string {
	if (offline) {
		return "Waiting for network…";
	}
	return typing ? "typing…" : "Xolacer · active today";
}

function CalmBar({ sub }: { sub: string }) {
	const fg = useTokenColor("foreground");
	const danger = useTokenColor("danger-ink");
	return (
		<View className="flex-row items-center justify-between px-4">
			<Glass
				className="h-11 w-11 items-center justify-center"
				label="Back"
				onPress={back}
				radius={22}
			>
				<Icon color={fg} name={BACK} size={19} weight="semibold" />
			</Glass>
			<Glass className="h-12 items-center justify-center px-5" radius={24}>
				<AppText className="text-[16px]" variant="subhead" weight="semibold">
					{COUNTERPART.name}
				</AppText>
				<AppText className="text-[11px]" color="muted" variant="caption">
					{sub}
				</AppText>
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
	);
}

export function ThreadHeader() {
	const { variant, thread } = useProto();
	const insets = useSafeAreaInsets();
	const page = useTokenColor("background");
	const { offline, typing } = thread.state;
	const sub = status(offline, typing);
	let bar: ReactNode;
	if (chromeOf(variant) === "imessage") {
		bar = (
			<IMessageBar plain={!(offline || typing)} quiet={offline} sub={sub} />
		);
	} else if (variant === "signal") {
		bar = <WhatsAppBar plain={false} quiet={offline} sub={sub} />;
	} else {
		bar = <CalmBar sub={sub} />;
	}
	return (
		<>
			<Stack.Screen options={{ headerShown: false }} />
			<View
				className="absolute top-0 right-0 left-0 z-10"
				pointerEvents="box-none"
				style={{ height: headerHeight(variant, insets.top) }}
			>
				<LinearGradient
					colors={[page, `${page}F2`, `${page}00`]}
					locations={[0, 0.7, 1]}
					pointerEvents="none"
					style={{
						bottom: -28,
						left: 0,
						position: "absolute",
						right: 0,
						top: 0,
					}}
				/>
				<View pointerEvents="box-none" style={{ marginTop: insets.top + 2 }}>
					{bar}
				</View>
			</View>
		</>
	);
}
