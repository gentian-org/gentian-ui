// What an app framed by the desktop may ask the browser for. Every frame the
// desktop opens an app in (a window, the content of a window, the mobile
// layer) uses this one list, so the three cannot drift apart.
//
// Each entry only lets the app ask: the browser still asks the user before a
// microphone, camera or screen share is used, and the clipboard is written
// only on a click in the app.
//
//   clipboard-write  "Copy link" and the like (Nextcloud Talk, shares)
//   display-capture  screen sharing in a call
//   fullscreen       full-screen video
export const FRAME_PERMISSIONS = [
  "geolocation",
  "microphone",
  "camera",
  "encrypted-media",
  "storage-access *",
  "notifications",
  "clipboard-write",
  "display-capture",
  "fullscreen",
].join("; ");
