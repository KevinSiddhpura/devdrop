import { Cable, Camera, CircleHelp, Folder, House, Share2 } from 'lucide-react';

/** Every page in the menu, in order. */
export const PAGE = {
  home: { name: 'Home', Icon: House },
  connections: { name: 'Connections', Icon: Cable },
  files: { name: 'Files', Icon: Folder },
  shared: { name: 'Shared', Icon: Share2 },
  captures: { name: 'Captures', Icon: Camera },
  help: { name: 'Help', Icon: CircleHelp },
};
export const MENU = Object.keys(PAGE);
/** What a link back to a page says. */
export const backTo = (id) => `Back to ${PAGE[id]?.name ?? 'Settings'}`;
