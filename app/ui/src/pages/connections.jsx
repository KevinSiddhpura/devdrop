import { useApp } from '@/lib/store';
import { Intro, Panes, Screen, Section } from '@/components/common/bits';
import { FirstSteps } from '@/components/connections/dialogs';
import { ConnectionList, LayoutSwitch, NewGroupButton } from '@/components/connections/list';

/** Every place with files, in one list. */
export function ConnectionsPage() {
  const { saved } = useApp();
  const open = saved.filter((c) => c.status === 'ok').length;
  return (
    <Screen>
      <Intro title={<>Your <span className="text-to">connections</span></>} art="connect">Every place where you keep files. Add as many as you like, name them, and put them in groups.</Intro>
      <Panes><div>
        <Section title="Saved" meta={saved.length > 0 && <div className="flex items-center gap-5"><span>{saved.length} saved, {open} connected</span>{saved.length > 1 && <NewGroupButton />}<LayoutSwitch /></div>}>
          {saved.length > 0 ? <ConnectionList /> : <div className="grid max-w-5xl gap-5 py-2">
            <p className="text-lg">Where do you keep your files? Choose one to begin. You can add more later.</p>
            <FirstSteps />
          </div>}
        </Section>
      </div></Panes>
    </Screen>
  );
}
