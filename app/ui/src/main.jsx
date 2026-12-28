import './index.css';
import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import '@/lib/settings';
import { begin, useApp } from '@/lib/store';
import { Flakes, Footer, MessageDialog, Toast, TopNav } from '@/components/common/frame';
import { useWide } from '@/components/common/bits';
import { useRightClick } from '@/components/common/right-click';
import { Ruler } from '@/components/common/rail';
import { NewsDialog, UpdateBar, UpdateDialog } from '@/components/common/update';
import { AddDialog } from '@/components/connections/dialogs';
import { ConnectionsPage } from '@/pages/connections';
import { Help } from '@/pages/help';
import { SettingsPage } from '@/pages/settings';

const PAGES = { connections: [ConnectionsPage, 'Connections'], help: [Help, 'Help'], settings: [SettingsPage, 'Settings'] };

function App() {
  const { route, loaded, closed, message } = useApp();
  const [Page, title] = PAGES[route];
  const beside = useWide(84);
  const right = useRightClick();
  useEffect(() => { document.title = `${title} | DevDrop`; }, [route]);
  if (closed) return <main className="title-bar grid min-h-screen place-content-center gap-4 p-8 text-center"><h1 className="display text-4xl">Closing DevDrop…</h1></main>;
  return (
    <div className="app" onContextMenu={right.open}>
      <button type="button" onClick={() => document.getElementById('main').focus()} className="caps fixed top-2 left-2 z-50 -translate-y-24 bg-primary px-5 py-3 text-primary-foreground focus:translate-y-0">Skip to the page</button>
      <TopNav />
      <Flakes />
      <div className="frame flex flex-1 flex-col">
        <main id="main" tabIndex={-1} className="min-w-0 flex-1 overflow-x-clip">{loaded && <><UpdateBar /><Page key={route} /></>}</main>
        <Footer />
      </div>
      {beside && loaded && <Ruler />}
      <div aria-live="polite" role="status" className="sr-only">{message}</div>
      <Toast />
      {loaded && <><NewsDialog /><UpdateDialog /><AddDialog /></>}
      <MessageDialog />
      {right.menu}
    </div>
  );
}
createRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>);
begin();
