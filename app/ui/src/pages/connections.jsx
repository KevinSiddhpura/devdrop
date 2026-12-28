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
            <p className="text-lg">Nothing here yet. This is how you connect a server of your own:</p>
            <Todo items={['Set up DevDrop on the server. Help shows how.', 'Copy its address, and AUTH_TOKEN from its .env file.', 'Choose New connection and fill them in. DevDrop remembers them, encrypted.']} />
            <div><AddButton>Connect a server</AddButton></div>
          </div>}
        </Section>
      </div></Panes>
    </Screen>
  );
}
