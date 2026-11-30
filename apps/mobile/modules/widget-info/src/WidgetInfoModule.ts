import { type NativeModule, requireOptionalNativeModule } from "expo";

type WidgetInfoNative = NativeModule<Record<string, never>> & {
	isAnyWidgetPlaced(): Promise<boolean>;
};

/** WidgetKit on iOS, the app-widget manager on Android. Null in a binary from before it. */
const native = requireOptionalNativeModule<WidgetInfoNative>("WidgetInfo");

/**
 * Is any Xolace widget on a home or lock screen right now? A build without
 * the module answers no.
 */
export function isAnyWidgetPlaced(): Promise<boolean> {
	return native ? native.isAnyWidgetPlaced() : Promise.resolve(false);
}
