/**
 * The home-screen widget's kind. Placed widgets refer to it, so it is permanent
 * once shipped: never rename it. `app.config.ts` registers the widget under it
 * and both layouts create it with it.
 */
export const XOLACE_WIDGET_KIND = "Xolace";

/**
 * The quick-action widget's kind: one tap to the action its settings pick
 * (Talk by default). Permanent once shipped, like `XOLACE_WIDGET_KIND`.
 */
export const QUICK_ACTION_WIDGET_KIND = "XolaceQuickAction";
