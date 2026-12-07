/**
 * The Gifts push switch (#1032), kept in `preferences.notifications.gifts`
 * (a notification preference like `letters`; absent = on) and read and
 * written here, as letters' and pieces' own switches are. It stops the
 * giver's "Your gift was claimed" push (`push.ts`).
 */
import { pushSwitch } from "../lib/notificationPrefs";

export const { getPush, setPush } = pushSwitch("gifts");
