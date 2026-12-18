/**
 * Spread on a view whose taps PostHog's autocapture must never send, for the view and
 * everything inside it. Autocapture (`captureTouches`, `providers/root-provider.tsx`)
 * walks up from the tapped view and drops the tap at the first view with this prop.
 */
export const NO_AUTOCAPTURE = { "ph-no-capture": true } as const;
