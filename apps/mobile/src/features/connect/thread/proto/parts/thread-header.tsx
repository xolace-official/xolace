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
import { BlurView, LinearGradient } from "@/components/shared/styled";
import { useScheme } from "@/design/scheme";
import { useTokenColor } from "@/lib/use-token-color";
import { useProto } from "../proto-context";
import { COUNTERPART } from "../proto-fixtures";
import { chromeOf, fallbackOf, type Variant } from "../use-proto-thread";
import { DROID_BAR_H, DroidBar } from "./droid-header";
import { Glass, HAS_GLASS } from "./glass";
import { IMessageBar, WhatsAppBar } from "./header-bars";
import { IMessageBar as RnIMessageBar } from "./header-bars-rn";
import { BACK, back, HELP, noop } from "./header-shared";
import { NATIVE_BAR_BG, NATIVE_BAR_H, NativeBar } from "./native-header";

/** How far the list starts below the top of the screen. */
export function headerHeight(variant: Variant, top: number): number {
	const fb = fallbackOf(variant);
	if (fb === "native") {
		return top + NATIVE_BAR_H;
	}
	if (fb === "droid") {
		return top + DROID_BAR_H;
	}
	return top + (chromeOf(variant) === "imessage" ? 100 : 60);
}

const IOS = process.env.EXPO_OS === "ios";

/** #1284: D and D1 float over a fade; D2 and D3 are bars the list starts under. */
function Backdrop({ variant }: { variant: Variant }) {
	const page = useTokenColor("background");
	const bar = useTokenColor(NATIVE_BAR_BG);
	const scheme = useScheme();
	const fb = fallbackOf(variant);
	if (fb === "native" && IOS) {
		return (
			<View className="absolute inset-0 border-separator border-b">
				<BlurView
					className="absolute inset-0"
					intensity={80}
					tint={
						scheme === "dark"
							? "systemChromeMaterialDark"
							: "systemChromeMaterialLight"
					}
				/>
			</View>
		);
	}
	if (fb === "native" || fb === "droid") {
		return (
			<View
				className="absolute inset-0 border-separator border-b"
				style={{ backgroundColor: fb === "native" ? bar : page }}
			/>
		);
	}
	// Without glass the near-solid fade reads as fog: keep it light so the page shows through.
	const fade = HAS_GLASS
		? { colors: [page, `${page}F2`, `${page}00`], locations: [0, 0.7, 1] }
		: {
				colors: [`${page}E0`, `${page}8C`, `${page}00`],
				locations: [0, 0.55, 1],
			};
	return (
		<LinearGradient
			colors={fade.colors as [string, string, string]}
			locations={fade.locations as [number, number, number]}
			pointerEvents="none"
			style={{
				bottom: -28,
				left: 0,
				position: "absolute",
				right: 0,
				top: 0,
			}}
		/>
	);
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
	const { offline, typing } = thread.state;
	const sub = status(offline, typing);
	const fb = fallbackOf(variant);
	let bar: ReactNode;
	if (fb === "flat") {
		bar = (
			<RnIMessageBar plain={!(offline || typing)} quiet={offline} sub={sub} />
		);
	} else if (fb === "native") {
		bar = <NativeBar sub={sub} />;
	} else if (fb === "droid") {
		bar = <DroidBar sub={sub} />;
	} else if (chromeOf(variant) === "imessage") {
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
				<Backdrop variant={variant} />
				<View
					pointerEvents="box-none"
					style={{
						marginTop: insets.top + (fb === "native" || fb === "droid" ? 0 : 2),
					}}
				>
					{bar}
				</View>
			</View>
		</>
	);
}
