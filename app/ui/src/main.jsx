import './index.css';
import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import '@/lib/settings';
import '@/lib/page-keys';
import { begin, useApp } from '@/lib/store';
import { loadTransfers } from '@/lib/files';
import { Flakes, Footer, MessageDialog, Toast, TopNav } from '@/components/common/frame';
import { useWide } from '@/components/common/bits';
import { useRightClick } from '@/components/common/right-click';
import { QuickSearch } from '@/components/common/quick';
import { Ruler } from '@/components/common/rail';
import { NewsDialog, UpdateBar, UpdateDialog } from '@/components/common/update';
import { AddDialog } from '@/components/connections/dialogs';
import { Dock } from '@/components/files/dock';
import { ConnectionsPage } from '@/pages/connections';
import { FilesPage } from '@/pages/files';
import { Help } from '@/pages/help';
import { HomePage } from '@/pages/home';
import { OpenPage } from '@/pages/open';
import { SettingsPage } from '@/pages/settings';
import { CapturePage } from '@/pages/capture';
import { CapturesPage } from '@/pages/captures';
import { SharedPage } from '@/pages/shared';
import { TrashPage } from '@/pages/trash';

const PAGES = { home: [HomePage, 'Home'], connections: [ConnectionsPage, 'Connections'], files: [FilesPage, 'Files'], shared: [SharedPage, 'Shared'], trash: [TrashPage, 'Trash'], open: [OpenPage, 'Files'], captures: [CapturesPage, 'Captures'], capture: [CapturePage, 'Capture'], help: [Help, 'Help'], settings: [SettingsPage, 'Settings'] };

function App() {
  const { route, place, loaded, closed, message } = useApp();
  const [Page, title] = PAGES[route];
  const beside = useWide(84);
  const right = useRightClick();
  // A file that's dropped beside the list would replace the page otherwise.
  useEffect(() => { const stop = (e) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); if (!e.target.closest?.('[data-drop]')) e.dataTransfer.dropEffect = 'none'; } }; for (const name of ['dragover', 'drop']) window.addEventListener(name, stop); return () => { for (const name of ['dragover', 'drop']) window.removeEventListener(name, stop); }; }, []);
  useEffect(() => { document.title = `${title} | DevDrop`; }, [route]);
  if (closed) return <main className="title-bar grid min-h-screen place-content-center gap-4 p-8 text-center"><h1 className="display text-4xl">Closing DevDrop…</h1></main>;
  return (
    <div className="app" onContextMenu={right.open}>
      <button type="button" onClick={() => document.getElementById('main').focus()} className="label fixed top-2 left-2 z-50 -translate-y-24 bg-primary px-5 py-3 text-primary-foreground focus:translate-y-0">Skip to the page</button>
      <TopNav />
      <Flakes />
      <div className="frame flex flex-1 flex-col">
        <main id="main" tabIndex={-1} className="min-w-0 flex-1 overflow-x-clip">{loaded && <><UpdateBar /><Page key={['open', 'capture'].includes(route) ? `${place.id}/${place.path}` : route} /></>}</main>
        <Dock />
        <Footer />
      </div>
      {beside && loaded && <Ruler />}
      <div aria-live="polite" role="status" className="sr-only">{message}</div>
      <Toast />
      {loaded && <><NewsDialog /><UpdateDialog /><AddDialog /><QuickSearch /></>}
      <MessageDialog />
      {right.menu}
    </div>
  );
}
createRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>);
begin().then(loadTransfers); // A download goes on when the page is loaded again.
