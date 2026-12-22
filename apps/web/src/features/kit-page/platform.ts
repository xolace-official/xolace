export type Platform = "ios" | "android" | "desktop";

const ANDROID = /android/i;
const IOS = /iphone|ipad|ipod/i;
const MAC = /macintosh/i;

/** From the request's user agent, where an iPad says it's a Mac. */
export function platformOf(userAgent: string): Platform {
	if (ANDROID.test(userAgent)) {
		return "android";
	}
	return IOS.test(userAgent) ? "ios" : "desktop";
}

/** The same, asked in the browser: no Mac has a touch screen, so one with it is an iPad. */
export function browserPlatform(): Platform {
	const { maxTouchPoints, userAgent } = navigator;
	return MAC.test(userAgent) && maxTouchPoints > 1
		? "ios"
		: platformOf(userAgent);
}
