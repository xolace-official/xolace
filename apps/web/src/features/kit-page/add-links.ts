/**
 * Where "Add to Xolace" goes: the app where it's installed, else its store
 * (ADR 0014). The app reads the same id from each (`kit-link-model.ts`).
 */
const PACKAGE = "com.xolaceincorg.xolace";

export const APP_STORE = "https://apps.apple.com/app/xolace/id6761601429";

/** The app's own scheme: iOS keeps a link to the page's own host in Safari. */
export const appLink = (shareId: string) => `xolace://kit/${shareId}`;

export const PLAY_STORE = `https://play.google.com/store/apps/details?id=${PACKAGE}`;

/** To install from: Play hands `referrer` to the app on its first open, and only then. */
export const playStore = (shareId: string) =>
	`${PLAY_STORE}&referrer=kit_${shareId}`;

/** Android opens the app or, without it, the fallback: no timer to guess with. */
export const androidLink = (shareId: string) =>
	`intent://kit/${shareId}#Intent;scheme=xolace;package=${PACKAGE};S.browser_fallback_url=${encodeURIComponent(playStore(shareId))};end`;
