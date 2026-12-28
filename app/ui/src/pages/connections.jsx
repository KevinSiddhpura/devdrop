import { useApp } from '@/lib/store';
import { Intro, Panes, Screen, Section, Todo } from '@/components/common/bits';
import { AddButton } from '@/components/connections/dialogs';
import { ConnectionList, LayoutSwitch } from '@/components/connections/list';

/** Every place with files, in one list. */
export function ConnectionsPage() {
  const { saved } = useApp();
  const open = saved.filter((c) => c.status === 'ok').length;
  return (
    <Screen>
      <Intro title={<>Your <span className="text-to">connections</span></>} art="connect">Every place where you keep files. Add as many as you like, name them, and put them in groups.</Intro>
      <Panes><div>
        <Section title="Saved" meta={saved.length > 0 && <div className="flex items-center gap-5"><span>{saved.length} saved, {open} connected</span><LayoutSwitch /></div>}>
          {saved.length > 0 ? <ConnectionList /> : <div className="grid max-w-3xl gap-6 py-2">
            <p className="text-lg">Nothing here yet. Connect the first place where you keep files:</p>
            <Todo items={['Choose Google Drive, OneDrive or your own server.', 'Sign in with Google or Microsoft in your browser. For a server, fill in its address and token instead.', 'Its files are under Files. Add more accounts whenever you like.']} />
            <div><AddButton>Connect your files</AddButton></div>
          </div>}
        </Section>
      </div></Panes>
    </Screen>
  );
}
