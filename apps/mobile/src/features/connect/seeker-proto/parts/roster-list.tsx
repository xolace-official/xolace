// PROTOTYPE (throwaway, #1290). The roster A and B open from Connect's floating button:
// today's card, plainly. It says nothing about whether you can ask; the profile does.
import { ScrollView, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import { XolacerAvatar } from "../../parts/xolacer-avatar";
import { type ProtoXolacer, XOLACERS } from "../seeker-fixtures";
import { actions } from "../use-seeker-proto";
import { TopBar } from "./bits";

export function RosterCard({
	x,
	onPress,
	children,
}: {
	x: ProtoXolacer;
	onPress: () => void;
	children?: React.ReactNode;
}) {
	return (
		<PressScale
			card
			className="gap-3 rounded-[24px] bg-surface p-4"
			onPress={onPress}
			style={{ borderCurve: "continuous" }}
		>
			<View className="flex-row items-center gap-3">
				<XolacerAvatar
					id={x.id}
					muted={x.full}
					name={x.name}
					online={x.present}
					size={52}
				/>
				<View className="flex-1 gap-0.5">
					<AppText variant="subhead" weight="semibold">
						{x.name}
					</AppText>
					<AppText color="muted" variant="caption">
						{x.full
							? "Full right now"
							: x.present
								? "Here now"
								: "Replies within a day"}{" "}
						· {x.rating}
					</AppText>
				</View>
			</View>
			<AppText color="muted" numberOfLines={2} variant="footnote">
				“{x.bio}”
			</AppText>
			<AppText color="accentInk" variant="caption" weight="semibold">
				{x.tags.join(" · ")}
			</AppText>
			{children}
		</PressScale>
	);
}

export function RosterList({ onOpen }: { onOpen: (x: ProtoXolacer) => void }) {
	return (
		<View className="flex-1 bg-background">
			<TopBar onBack={() => actions.go("connect")} title="Find a Xolacer" />
			<ScrollView contentContainerClassName="gap-3 px-4 pt-2 pb-40">
				<AppText className="px-1 pb-1" color="muted" variant="footnote">
					Trained peers, not therapists or AI. Ask one; they answer when they
					can.
				</AppText>
				{XOLACERS.map((x) => (
					<RosterCard key={x.id} onPress={() => onOpen(x)} x={x} />
				))}
			</ScrollView>
		</View>
	);
}
