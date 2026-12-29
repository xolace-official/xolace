/**
 * Message previews wait until a push can carry the message (#1324 on iOS, #1325 on Android): until
 * then "Name and message" would promise more than it does. Those tickets offer it, on builds with
 * Chat v1 (`CHAT_V1`). The server keeps to the choice already.
 */
export const CHAT_PREVIEWS_OFFERED: boolean = false;
