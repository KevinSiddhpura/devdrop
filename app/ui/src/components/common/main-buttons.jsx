// What people come for most, at the top of every page: putting files somewhere, and taking a picture of the screen.
import { useRef } from 'react';
import { AppWindow, Camera, Crop, List, Monitor, Plus, Upload, Video } from 'lucide-react';
import { cn } from 'cn';
import { set, showError, useApp, visit } from '@/lib/store';
import { takeOne } from '@/lib/captures';
import { base, fromPicker, upload } from '@/lib/files';
import { iconOf } from '@/lib/kinds';
import { MenuItems } from '@/components/common/right-click';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';

const cell = 'label flex items-center gap-2 px-5 whitespace-nowrap';

export function CaptureButton({ wide }) {
  const ways = [['area', 'An area', Crop], ['window', 'A window', AppWindow], ['screen', 'The whole screen', Monitor], ['record', 'Record a video', Video]];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild><button type="button" aria-label="Capture" title="Capture the screen" className={cn(cell, 'border-l text-foreground transition-colors hover:bg-muted', !wide && 'min-w-12 justify-center px-3')}><Camera className="size-5" aria-hidden="true" />{wide && 'Capture'}</button></DropdownMenuTrigger>
      <DropdownMenuContent align="end"><MenuItems items={[...ways.map(([way, label, Icon]) => ({ label, Icon, run: () => takeOne(way) })), null, { label: 'All captures', Icon: List, run: () => visit('#/captures') }]} /></DropdownMenuContent>
    </DropdownMenu>
  );
}

/** A button that puts files into the folder that's open, or into the top folder of a connection. With more than one of those, it asks which. The rest goes to the menu. */
export function UploadButton({ children, button, ...menu }) {
  const { saved, route, place } = useApp();
  const picker = useRef(null);
  const into = useRef(null);
  const works = saved.filter((c) => c.status === 'ok');
  const open = route === 'files' && works.find((c) => c.id === place.id);
  const choose = (c, folder = '') => { into.current = [c.id, folder]; picker.current.click(); };
  const title = open ? `Upload to ${place.path ? base(place.path) : open.name} (Ctrl+U)` : 'Upload (Ctrl+U)';
  return (
    <>
      <input ref={picker} type="file" multiple hidden aria-label="Files to upload" onChange={(e) => { const list = fromPicker(e.target.files); e.target.value = ''; upload(...into.current, list).catch(showError); }} />
      {open || works.length < 2 ? <button type="button" {...button} disabled={!works.length} title={title} onClick={() => (open ? choose(open, place.path) : choose(works[0]))}>{children}</button>
        : <DropdownMenu {...menu}><DropdownMenuTrigger asChild><button type="button" {...button} title={title}>{children}</button></DropdownMenuTrigger><DropdownMenuContent align="end"><MenuItems items={works.map((c) => ({ label: c.name, Icon: iconOf(c), run: () => choose(c) }))} /></DropdownMenuContent></DropdownMenu>}
    </>
  );
}
export function TopUpload() {
  const { saved, uploading } = useApp();
  const look = cn(cell, 'bg-primary text-primary-foreground transition-opacity hover:opacity-85 disabled:opacity-50');
  if (!saved.length) return <button type="button" className={look} onClick={() => set({ adding: true })}><Plus className="size-4" aria-hidden="true" />Connect</button>;
  return <UploadButton button={{ className: look, 'data-upload': '' }} open={uploading} onOpenChange={(o) => set({ uploading: o })}><Upload className="size-4" aria-hidden="true" />Upload</UploadButton>;
}
