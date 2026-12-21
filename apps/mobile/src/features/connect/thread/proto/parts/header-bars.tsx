// PROTOTYPE (throwaway, #1271). Android and iOS < 26 draw the React Native bars;
// header-bars.ios.tsx draws SwiftUI glass ones on iOS 26.
import {
	IMessageBar as RnIMessage,
	WhatsAppBar as RnWhatsApp,
} from "./header-bars-rn";
import type { BarProps } from "./header-shared";

export function IMessageBar(props: BarProps) {
	return <RnIMessage {...props} />;
}

export function WhatsAppBar(props: BarProps) {
	return <RnWhatsApp {...props} />;
}
