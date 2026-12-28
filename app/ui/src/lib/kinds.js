import { Cloud, HardDrive, Laptop, Server } from 'lucide-react';

// What the page says about each kind of connection. What each can do comes from the service, in `does`.
export const KINDS = {
  google: { Icon: HardDrive, name: 'Google Drive', about: 'Any Google account', by: 'Google', web: 'https://drive.google.com', bin: 'the trash of Google Drive' },
  onedrive: { Icon: Cloud, name: 'OneDrive', about: 'Personal, work or school', by: 'Microsoft', web: 'https://onedrive.live.com', bin: 'the recycle bin of OneDrive' },
  server: { Icon: Server, name: 'Your own server', about: 'Runs DevDrop', bin: 'the trash' },
};
export const isCloud = (c) => Boolean(c?.account);
export const kindOf = (c) => KINDS[c?.kind] ?? KINDS.server;
export const iconOf = (c) => (!isCloud(c) && /^http:/.test(c.address) ? Laptop : kindOf(c).Icon);
/** The website of a connection. */
export const webOf = (c) => (isCloud(c) ? c.about?.web ?? kindOf(c).web : c.address);
