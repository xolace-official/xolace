/**
 * The Pieces push switch (#1005), kept in `preferences.notifications.pieces`
 * (a notification preference like `letters`; absent = on) and read and
 * written here, as letters' own switch is.
 */
import { pushSwitch } from "../lib/notificationPrefs";

export const { getPush, setPush } = pushSwitch("pieces");
