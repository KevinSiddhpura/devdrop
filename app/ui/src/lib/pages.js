import { Cable, Camera, CircleHelp, Folder } from 'lucide-react';

/** Every page in the menu, in order. */
export const PAGE = {
  connections: { name: 'Connections', Icon: Cable },
  files: { name: 'Files', Icon: Folder },
  captures: { name: 'Captures', Icon: Camera },
  help: { name: 'Help', Icon: CircleHelp },
};
export const MENU = Object.keys(PAGE);
/** What a link back to a page says. */
export const backTo = (id) => `Back to ${PAGE[id]?.name ?? 'Settings'}`;
