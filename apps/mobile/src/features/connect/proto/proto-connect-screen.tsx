// PROTOTYPE (throwaway, wayfinder "Connect screen and chat list", #1275). Never merge to dev.
// Three Connect screens on fake data, mounted on the real Connect tab (dev builds only):
//   xolace://connect?variant=imessage|signal|today|mix|flat
// The pill above the tab bar switches variant and drives the scenarios (seeker or Xolacer,
// holding / intro / list, offline, an arrival, empty, loading). A chat opens the thread
// prototype's verdict (variant D).

import { router, Stack } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import type { ReactNode } from "react";
import { Platform, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { ProtoList } from "./parts/list-shell";
import { ProtoSheets } from "./parts/sheets";
import { Holding, Intro } from "./parts/switch-over";
import { Switcher, VARIANTS } from "./parts/switcher";
import { sortChats } from "./proto-model";
import {
	useProtoConnect,
	type Variant,
	visibleChats,
} from "./use-proto-connect";
import { IMessageConnect, IMessageRow } from "./variants/imessage";
import { MixConnect } from "./variants/mix";
import { MixRow } from "./variants/mix-row";
import { Flat } from "./variants/mix-top";
import { SignalConnect, SignalRow } from "./variants/signal";
import { TodayConnect, TodayRow } from "./variants/today";

export const asVariant = (v: string | undefined): Variant | null =>
	VARIANTS.some((x) => x.key === v) ? (v as Variant) : null;

export function ProtoConnect({
	variant,
	letters,
}: {
	variant: Variant;
	letters: ReactNode;
}) {
	const { stage, offline } = useProtoConnect();
	const header = useHeaderHeight();
	let body: ReactNode;
	if (stage === "holding") {
		body = (
			<>
				<Stack.Screen
					options={{
						headerLargeTitle: false,
						title: offline ? "Connecting…" : "Connect",
					}}
				/>
				<Holding top={Platform.OS === "ios" ? header : 0} />
			</>
		);
	} else if (variant === "imessage") {
		body = <IMessageConnect />;
	} else if (variant === "signal") {
		body = <SignalConnect />;
	} else if (variant === "mix" || variant === "flat") {
		body = <MixConnect flat={variant === "flat"} />;
	} else {
		body = <TodayConnect letters={letters} />;
	}
	return (
		<View className="flex-1 bg-background">
			{body}
			<Intro />
			<ProtoSheets request={variant === "signal" ? "thread" : "sheet"} />
			<Switcher variant={variant} />
		</View>
	);
}

/** The archived screen each variant pushes: its own rows, and Signal's rule as a note. */
export function ProtoArchived({ variant }: { variant: Variant }) {
	const s = useProtoConnect();
	const rows = sortChats(visibleChats(s)).filter((c) => c.archived);
	const Row = {
		flat: MixRow,
		imessage: IMessageRow,
		mix: MixRow,
		signal: SignalRow,
		today: TodayRow,
	}[variant];
	return (
		<Flat value={variant === "flat"}>
			<View className="flex-1 bg-background">
				<Stack.Screen options={{ title: "Archived" }} />
				<ProtoList
					footer={
						rows.length === 0 ? (
							<AppText center className="py-14" color="muted" variant="callout">
								Nothing archived
							</AppText>
						) : null
					}
					header={
						<AppText
							center
							className="px-8 py-3"
							color="muted"
							variant="caption"
						>
							Archived chats come back to your list when there's new activity.
							Only you see this.
						</AppText>
					}
					renderRow={(c) => <Row chat={c} />}
					rows={rows}
				/>
				<ProtoSheets request={variant === "signal" ? "thread" : "sheet"} />
			</View>
		</Flat>
	);
}

export const backToConnect = () => router.back();
