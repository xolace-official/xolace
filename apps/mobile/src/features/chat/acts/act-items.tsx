import { Button, Menu, Section } from "@expo/ui/swift-ui";
import { disabled } from "@expo/ui/swift-ui/modifiers";
import { NEEDS_CONNECTION } from "@/lib/connection/use-needs-connection";
import { COPY } from "../copy";
import {
	ACT_ICON,
	type Act,
	type ActsOn,
	archiveAct,
	canDo,
	type IconAct,
	isDanger,
	labelOf,
	MUTES,
	readAct,
} from "./acts";

/** A chat's acts as the items of a SwiftUI menu. Why some are greyed is over them. */
export function ActItems({
	chat,
	connected,
	onAct,
}: {
	chat: ActsOn;
	connected: boolean;
	onAct: (act: Act) => void;
}) {
	const one = (act: IconAct) => (
		<Button
			label={labelOf(act, chat.reports)}
			modifiers={canDo(act, connected) ? undefined : [disabled(true)]}
			onPress={() => onAct(act)}
			role={isDanger(act) ? "destructive" : undefined}
			systemImage={ACT_ICON[act].ios}
		/>
	);
	return (
		<>
			<Section title={connected ? undefined : NEEDS_CONNECTION}>
				{chat.profile ? one("profile") : null}
				{chat.reading ? one(readAct(chat.reading)) : null}
				{chat.muted ? one("unmute") : null}
				{chat.muted || !connected ? null : (
					<Menu label={COPY.acts.mute} systemImage={ACT_ICON.always.ios}>
						{MUTES.map((act) => (
							<Button
								key={act}
								label={COPY.acts.muteFor[act]}
								onPress={() => onAct(act)}
							/>
						))}
					</Menu>
				)}
				{chat.muted || connected ? null : (
					// A menu inside a menu can't be greyed.
					<Button
						label={COPY.acts.mute}
						modifiers={[disabled(true)]}
						onPress={() => undefined}
						systemImage={ACT_ICON.always.ios}
					/>
				)}
				{one(archiveAct(chat))}
				{chat.rates ? one(chat.rates) : null}
			</Section>
			{chat.reports === undefined && !chat.canBlock ? null : (
				<Section>
					{chat.reports === undefined ? null : one("report")}
					{chat.canBlock ? one("block") : null}
				</Section>
			)}
			{chat.stops?.length ? (
				<Section>
					{chat.stops.includes("rest") ? one("rest") : null}
					{one("end")}
				</Section>
			) : null}
		</>
	);
}
