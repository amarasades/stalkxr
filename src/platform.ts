export const isMac = navigator.platform.startsWith("Mac");
export const shortcuts = isMac
  ? { open: "⌘O", save: "⌘S", saveAs: "⇧⌘S", copy: "⌘C" }
  : { open: "Ctrl+O", save: "Ctrl+S", saveAs: "Ctrl+Shift+S", copy: "Ctrl+C" };
