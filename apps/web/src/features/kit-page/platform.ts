export type Platform = "ios" | "android" | "desktop";

const ANDROID = /android/i;
const IOS = /iphone|ipad|ipod/i;
const IPAD = /ipad/i;
const MAC = /macintosh/i;

/** From the request's user agent, where an iPad says it's a Mac. */
export function platformOf(userAgent: string): Platform {
	if (ANDROID.test(userAgent)) {
		return "android";
	}
	return IOS.test(userAgent) ? "ios" : "desktop";
}

/** Asked in the browser: no Mac has a touch screen, so one with it is an iPad. */
export function isIPad(): boolean {
	const { maxTouchPoints, userAgent } = navigator;
	return IPAD.test(userAgent) || (MAC.test(userAgent) && maxTouchPoints > 1);
}

/** The same as `platformOf`, asked in the browser, which can tell an iPad from a Mac. */
export const browserPlatform = (): Platform =>
	isIPad() ? "ios" : platformOf(navigator.userAgent);
