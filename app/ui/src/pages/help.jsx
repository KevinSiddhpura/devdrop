import { ArrowUpRight } from 'lucide-react';
import { AUTHOR } from '@/lib/author';
import { opens } from '@/lib/store';
import { Fold, Intro, Panes, Screen, Section } from '@/components/common/bits';
import { ServerSetup } from '@/components/connections/dialogs';
import { Button } from '@/components/ui/button';

const QUESTIONS = [
  ['Can DevDrop see my Google or Microsoft password?', 'No. You sign in on their own page. DevDrop only gets a key to your files, encrypted on this computer.'],
  ['It asks me to sign in again', 'Google and Microsoft end a sign-in after a password change or months without use. Choose Sign in next to the connection. After moving DevDrop to another computer, you do this once too.'],
  ['How do I open and choose files?', 'A click opens a file. Tick one, and a click ticks others too. The eye shows a preview.'],
  ['How do I find something again?', 'Ctrl+K searches every connection. Right-click something and choose Star to keep it on the left.'],
  ['How do I capture or record my screen?', 'Open Captures and choose an area, a window or the whole screen. Recordings have no sound. Turn on Share automatically, and every link is copied for you.'],
  ['Who can open my links?', 'On your own server, anyone with the link, unless you set an end date or a password under Who can open the link. On Google Drive and OneDrive, only people who can already open the file.'],
  ['How do I send several files at once?', 'On your own server, tick them and choose Share. The other person gets one link to a page with everything, and can look at the files before downloading them.'],
  ['Where do I see what I share?', 'On the Shared page. It lists every link, how often it was opened and when it ends. Change or stop it there. Files marks what is shared, and its filter can show only that.'],
  ['Can links use my own domain?', 'Yes, on your own server. Choose Domain for links on the Shared page. It shows what to do.'],
  ['How do I change a Google Doc or Sheet?', 'A click shows it. Choose Edit in Google Drive to change it, or right-click it to download it as an Office file.'],
  ['How do I copy files to another connection?', 'Drag them onto it on the left, or right-click them and choose Copy to.'],
  ['How do I sign or change a PDF?', 'Open it and use the buttons above the page. The file only changes when you choose Save.'],
  ['How do I connect another computer to my server?', 'Each link works for one computer. Run sudo devdrop connect on the server, or type connect in the console of its panel, for a new one.'],
  ['The server doesn\'t accept my token', 'Paste a new connection link instead. If you use a token, take AUTH_TOKEN, not UPLOAD_TOKEN.'],
  ['My browser warns about my server', 'Without a domain, the server makes its own certificate. This app knows it, but browsers don\'t. A domain solves that, and the guide shows how.'],
  ['I deleted something by mistake', 'Open the connection under Files, then Trash. Things stay there for 30 days.'],
  ['I lost a computer', 'Under Files, open the menu next to the server, choose Connected computers, and remove it. It\'s shut out right away. You can also run sudo devdrop connections and sudo devdrop unlink on the server, or type connections and unlink in the console of its panel. For Google Drive and OneDrive, remove DevDrop in your account there.'],
  ['Where is everything kept?', 'In the data folder next to DevDrop.exe. To move DevDrop, quit it and move the whole folder.'],
  ['How do I quit?', 'Use the power button at the top. Closing the window leaves DevDrop running next to the clock.'],
];

const KEYS = [
  ['Everywhere', [['Ctrl+K', 'Search every connection'], ['Ctrl+F', 'Search on this page or in a PDF'], ['Ctrl+A', 'Choose everything'], ['Ctrl+1 to Ctrl+6', 'Go to a page in the menu'], ['Ctrl+,', 'Settings'], ['Alt+Left, Alt+Right', 'Back and forward'], ['Ctrl+Z', 'Undo deleting, while Undo is shown'], ['F5', 'Refresh'], ['F1', 'Help']]],
  ['In a list', [['Arrow keys', 'Go from one to the next'], ['A letter', 'Go to the next name that starts with it'], ['Space', 'Tick or untick'], ['Shift+Arrow keys', 'Tick several'], ['Delete', 'Delete, or stop sharing'], ['Esc', 'Untick everything']]],
  ['In Files', [['Enter', 'Open'], ['Shift+Enter', 'Preview'], ['F2', 'Rename'], ['Ctrl+X, Ctrl+C, Ctrl+V', 'Cut, copy and paste'], ['Ctrl+Shift+N', 'New folder'], ['Ctrl+U', 'Upload'], ['Backspace', 'One folder up']]],
  ['In an open file', [['Ctrl+S', 'Save'], ['Left, Right', 'File before and next file'], ['Esc', 'Close']]],
  ['In a video or a sound', [['Left, Right', '5 seconds back or forward'], ['Up, Down', 'Volume'], ['Space', 'Pause or play'], ['M', 'Sound off or on'], ['F', 'Full screen'], ['Ctrl+Left, Ctrl+Right', 'File before and next file']]],
];

export function Help() {
  return (
    <Screen>
      <Intro title={<>How it <span className="text-to">works</span></>} art="help">DevDrop talks to your clouds and servers directly. Nothing goes through anyone else.</Intro>
      <Panes cols="1fr 1fr">
        <div><Section title="Set up your own server">
          <ServerSetup />
          <div><Button asChild variant="outline"><a href={`${AUTHOR.project}#readme`} target="_blank" rel="noreferrer" aria-label={`Read the guide, ${opens()}`}>Read the guide<ArrowUpRight aria-hidden="true" /></a></Button></div>
        </Section>
        <Section title="Keyboard shortcuts"><div className="grid gap-6">{KEYS.map(([where, keys]) => <div key={where}><h3 className="font-semibold">{where}</h3><dl className="divide-y">{keys.map(([key, what]) => <div key={key} className="flex flex-wrap items-baseline justify-between gap-x-6 py-2"><dt>{what}</dt><dd className="font-mono text-sm text-muted-foreground">{key}</dd></div>)}</dl></div>)}</div></Section></div>
        <div><Section title="Questions"><div>{QUESTIONS.map(([q, a]) => <div key={q} className="-mt-px"><Fold title={q}><p>{a}</p></Fold></div>)}</div></Section></div>
      </Panes>
    </Screen>
  );
}
