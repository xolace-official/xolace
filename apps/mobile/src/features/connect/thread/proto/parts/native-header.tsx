// PROTOTYPE (throwaway, #1284). D2's header on Android: a Material 3 TopAppBar in Compose,
// solid, with the list starting under it (Google Messages). Avatar, name and status as
// the title; help and overflow as actions. native-header.ios.tsx is iOS 18 Messages' bar.
import ArrowBack from "@expo/material-symbols/arrow_back.xml";
import MoreVert from "@expo/material-symbols/more_vert.xml";
import Support from "@expo/material-symbols/support.xml";
import {
	Column,
	Icon,
	IconButton,
	RNHostView,
	Row,
	Text,
	TopAppBar,
} from "@expo/ui/jetpack-compose";
import { ThemedHost } from "@/components/shared/themed-host";
import { useTokenColor } from "@/lib/use-token-color";
import { XolacerAvatar } from "../../../parts/xolacer-avatar";
import { COUNTERPART } from "../proto-fixtures";
import { back, noop } from "./header-shared";

/** Below the status bar: Material's small top app bar. */
export const NATIVE_BAR_H = 64;
export const NATIVE_BAR_BG = "surface-secondary";

export function NativeBar({ sub }: { sub: string }) {
	const fg = useTokenColor("foreground");
	const muted = useTokenColor("muted");
	const danger = useTokenColor("danger-ink");
	const bar = useTokenColor(NATIVE_BAR_BG);
	return (
		<ThemedHost matchContents={{ vertical: true }} style={{ width: "100%" }}>
			<TopAppBar
				colors={{
					actionIconContentColor: fg,
					containerColor: bar,
					navigationIconContentColor: fg,
					titleContentColor: fg,
				}}
				windowInsets={{ bottom: 0, end: 0, start: 0, top: 0 }}
			>
				<TopAppBar.NavigationIcon>
					<IconButton onClick={back}>
						<Icon contentDescription="Back" source={ArrowBack} tint={fg} />
					</IconButton>
				</TopAppBar.NavigationIcon>
				<TopAppBar.Title>
					<Row
						horizontalArrangement={{ spacedBy: 12 }}
						verticalAlignment="center"
					>
						<RNHostView matchContents>
							<XolacerAvatar
								id={COUNTERPART.id}
								name={COUNTERPART.name}
								size={40}
							/>
						</RNHostView>
						<Column>
							<Text maxLines={1} style={{ typography: "titleMedium" }}>
								{COUNTERPART.name}
							</Text>
							<Text
								color={muted}
								maxLines={1}
								style={{ typography: "bodySmall" }}
							>
								{sub}
							</Text>
						</Column>
					</Row>
				</TopAppBar.Title>
				<TopAppBar.Actions>
					<IconButton onClick={noop}>
						<Icon
							contentDescription="Get help"
							source={Support}
							tint={danger}
						/>
					</IconButton>
					<IconButton onClick={noop}>
						<Icon contentDescription="More" source={MoreVert} tint={fg} />
					</IconButton>
				</TopAppBar.Actions>
			</TopAppBar>
		</ThemedHost>
	);
}
