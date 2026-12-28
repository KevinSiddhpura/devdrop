import { ArrowUpRight } from 'lucide-react';
import { AUTHOR } from '@/lib/author';
import { opens } from '@/lib/store';
import { Fold, Intro, Panes, Screen, Section } from '@/components/common/bits';
import { ServerSetup } from '@/components/connections/dialogs';
import { Button } from '@/components/ui/button';

const QUESTIONS = [
  ['Can DevDrop see my Google or Microsoft password?', 'No. You sign in on their own page in your browser. DevDrop only gets a key to your files, which is encrypted on this computer.'],
  ['It asks me to sign in again', 'Google and Microsoft end a sign-in after a password change, or when it wasn\'t used for months. Choose Sign in next to the connection. Your files aren\'t affected.'],
  ['How do I open and choose files?', 'A click opens a file. To choose files, tick the first one. From then on, a click anywhere on another one ticks it too, and Shift ticks everything in between. The eye shows a preview without opening the file, so you can check what you ticked. The buttons above the list switch between a grid, a list and a compact list, and each folder remembers its own.'],
  ['How do I find something again?', 'Press Ctrl+K anywhere to search every connection at once. Right-click a file or folder and choose Star to keep it in the list on the left, where the files you opened last are too. Filter shows only one kind of file, or only what changed lately.'],
  ['How do I capture my screen?', 'Open Captures and choose an area, a window or the whole screen, or turn on the keyboard shortcuts there. Mark or hide parts of the picture, then choose Send and copy link. It goes to the connection and folder you chose, and the link is ready to paste.'],
  ['Can the link be copied by itself?', 'Yes. Turn on Share automatically under Captures, or in the menu of the icon next to the clock. Every capture and recording is then uploaded, and its link is ready to paste. Turn it off to edit captures first.'],
  ['How do I record my screen?', 'Open Captures, choose Record the screen, and drag over the part you want, or choose Whole screen at the top. A small bar shows the time. Choose Stop there, or press the shortcut again. Then send it as a video, or make a GIF of it first. Sound isn\'t recorded.'],
  ['Can I copy text from a picture?', 'Yes. Choose Copy text or a QR code under Captures and drag over it, or use the button for it on any picture you open. It\'s read on this computer and works best with English and other languages in Latin letters.'],
  ['Can I keep something in view while I work?', 'Yes. Choose Pin to the screen under Captures and drag over it. It stays on top of all windows. Drag it to move it, turn the mouse wheel to change its size, and double-click it to close it.'],
  ['How do I open a file on my phone?', 'Right-click the file and choose Show link as a QR code, then point the phone\'s camera at it. For captures you sent, there is a button next to Copy link. The phone has to be able to reach your server.'],
  ['Who can open the link of a capture?', 'With a server of your own, anybody you give the link to. With Google Drive and OneDrive, only people who can already open the file there.'],
  ['How do I put connections in groups?', 'Right-click a connection and choose Move to group, or drag it onto another group. Click the name of a group to fold it up.'],
  ['How do I open a Google Doc or Sheet?', 'A click shows it for reading. To change it, choose Edit in Google Drive, which opens it in your browser. Right-click it to download it as a Word, Excel or PowerPoint file.'],
  ['How do I copy files to another connection?', 'Drag them onto it in the list on the left, or right-click them and choose Copy to. They pass through this computer, and the ones you copied stay where they are. Documents of Google itself arrive as Word, Excel or PowerPoint files.'],
  ['How do I sign or change a PDF?', 'Open it and use the buttons above the page: highlight, write, draw, add a picture, sign or comment. Forms can be filled in right away. Drag the small pages on the left to move them, or right-click one. Nothing changes in the file until you choose Save.'],
  ['How do I connect another computer to my server?', 'Each link works for one computer. For another one, run sudo devdrop connect on the server, type connect in the console of its panel, or open its address in a browser, sign in and choose Connect the app.'],
  ['The server doesn\'t accept my token', 'Make a new connection link on the server and paste that instead. With a token, use AUTH_TOKEN, not UPLOAD_TOKEN, and copy all of it. After changing it on the server, DevDrop has to be restarted there.'],
  ['It says the server needs a secure address', 'Over plain http://, anyone on the same network could read your token. Every way to set up a server on this page adds HTTPS by itself. Then use the connection link. Only a server on this very computer may do without.'],
  ['My browser warns about my server', 'On a port of its own or on a panel, DevDrop makes its own certificate. This app knows it from the connection link, but browsers don\'t, and people you send a file link to see the warning too. A domain with a web server in front solves that. The guide shows how.'],
  ['It asks for a token again', 'Tokens and sign-ins are locked to your Windows account on this computer. After moving the DevDrop folder to another computer, give each one once more.'],
  ['I deleted something by mistake', 'Open Files, choose the connection, then Trash, and put it back. It stays there for 30 days. For OneDrive, the link opens its recycle bin on the web.'],
  ['Who can open my files?', 'On a server of your own, anyone who has the link of a file can open it, but nobody can list your files without a token. Setup makes links that can\'t be guessed.'],
  ['Can links use my own domain?', 'Yes, on a server of your own. Open Files, choose the server, then Domain for links. It shows the record to add where you bought the domain, checks that it works, and gets the certificate. A subdomain such as files.example.com works too, and links you gave away before keep working.'],
  ['Can a link end, or need a password?', 'Yes, on a server of your own. Right-click a file, choose Who can open the link, and choose when it ends and whether it needs a password, or turn it off. For captures, choose when their links end under Captures. The server needs the newest version of DevDrop.'],
  ['I lost a computer', 'Open Files, choose the server, then Computers, and remove it. It\'s shut out right away.'],
  ['Where is everything kept?', 'In the data folder next to DevDrop.exe. To move DevDrop, quit it and move the whole folder.'],
  ['How do I quit?', 'Closing the window leaves DevDrop running next to the clock. Use the power button at the top, or right-click the icon and choose Quit. You can change this in Settings.'],
];

const KEYS = [
  ['Ctrl+K', 'Search every connection'], ['Arrow keys', 'Go from one file to the next'], ['Enter', 'Open'], ['Space', 'Tick or untick'], ['Ctrl+A', 'Tick everything'],
  ['F2', 'Rename'], ['Delete', 'Delete'], ['Ctrl+X, Ctrl+C, Ctrl+V', 'Cut, copy and paste files'], ['Ctrl+S', 'Save an open document'], ['Ctrl+F', 'Search in an open PDF'], ['Esc', 'Close an open file or a window'],
];

export function Help() {
  return (
    <Screen>
      <Intro title={<>How it <span className="text-to">works</span></>} art="help">DevDrop runs on this computer and talks to your clouds and servers directly. Nothing goes through anyone else.</Intro>
      <Panes cols="1fr 1fr">
        <Section title="Set up your own server">
          <ServerSetup />
          <div><Button asChild variant="outline"><a href={`${AUTHOR.project}#readme`} target="_blank" rel="noreferrer" aria-label={`Read the guide, ${opens()}`}>Read the guide<ArrowUpRight aria-hidden="true" /></a></Button></div>
        </Section>
        <div><Section title="Questions"><div>{QUESTIONS.map(([q, a]) => <div key={q} className="-mt-px"><Fold title={q}><p>{a}</p></Fold></div>)}</div></Section>
        <Section title="Keyboard shortcuts"><dl className="divide-y">{KEYS.map(([keys, what]) => <div key={keys} className="flex flex-wrap items-baseline justify-between gap-x-6 py-2"><dt>{what}</dt><dd className="font-mono text-sm text-muted-foreground">{keys}</dd></div>)}</dl></Section></div>
      </Panes>
    </Screen>
  );
}
