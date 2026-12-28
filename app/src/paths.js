// Where things are on this computer. Everything is inside the DevDrop folder.
import path from 'node:path';

export const ROOT = path.join(import.meta.dirname, '..');
/** The Windows app keeps its files one folder deeper, so it says where a person's own things go. */
const HOME = process.env.DEVDROP_HOME ?? ROOT;
/** The built interface. */
export const PUBLIC = path.join(ROOT, 'public');
/** Connections, locked sign-ins, settings and the log. Never part of the project itself. */
export const DATA = path.join(HOME, 'data');
/** Where downloaded files go, until somebody chooses another folder. */
export const DOWNLOADS = path.join(HOME, 'downloads');
