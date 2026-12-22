export const methods = {
  browser: {
    name: "Browser sync",
    summary: "Convenient for smaller lists",
    info: "Reads followers through your signed-in browser. Shorter lists usually finish faster. Instagram may restrict your account for automated collection, even on a small profile."
  },
  drive: {
    name: "Google Drive",
    summary: "Latest Instagram export",
    info: "Checks the latest official export without opening Instagram. Google grants read access to all Drive files. Stalkxr downloads only follower JSON files. Daily exports can be partial, so missing names never trigger alerts."
  },
  file: {
    name: "Import file",
    summary: "Lowest account risk",
    info: "Reads a file on this PC without signing in or contacting Instagram. Choose an All time export with every follower file. A partial list can make someone look like they unfollowed you."
  }
};
export type Method = keyof typeof methods;
export function preferred(saved:string|null, browser:boolean, drive:boolean):Method {
  if(saved==="drive"||saved==="browser"||saved==="file") return saved;
  return browser?"browser":drive?"drive":"file";
}
