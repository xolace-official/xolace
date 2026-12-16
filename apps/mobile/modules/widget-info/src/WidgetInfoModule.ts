/**
 * What the app may know about its own widget (#959). Whether one is placed:
 * on iOS, WidgetKit's current configurations; on Android, widget ids across
 * every provider in the app's package, which covers the generated
 * `XolaceProvider` in every variant. The widget sync host reports the first
 * yes as `placed`; Settings › Widget uses `canRequestPin` and
 * `requestPinWidget`. `requireOptionalNativeModule` keeps a build without the
 * module working: it answers no to each.
 */
import { type NativeModule, requireOptionalNativeModule } from "expo";

type WidgetInfoNative = NativeModule<Record<string, never>> & {
	isAnyWidgetPlaced(): Promise<boolean>;
	/** Android only, and missing from binaries built before it. */
	canRequestPin?: () => boolean;
	/** Android only, and missing from binaries built before it. */
	requestPinWidget?: () => Promise<boolean>;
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

/**
 * Can the app open the launcher's "Add to home screen" sheet for its widget?
 * Android 8+ on a launcher that supports it. Always no on iOS, which has no
 * such sheet, and in a binary from before it: those show the steps instead.
 */
export function canRequestPin(): boolean {
	try {
		return native?.canRequestPin?.() ?? false;
	} catch {
		return false;
	}
}

/**
 * Opens the launcher's sheet for adding the Xolace widget. Resolves true once
 * the sheet was asked for (the user still confirms there), false when it
 * couldn't be.
 */
export function requestPinWidget(): Promise<boolean> {
	const request = native?.requestPinWidget;
	return request ? request() : Promise.resolve(false);
}
