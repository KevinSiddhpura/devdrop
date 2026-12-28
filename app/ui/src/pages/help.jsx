import { ArrowUpRight } from 'lucide-react';
import { AUTHOR } from '@/lib/author';
import { opens } from '@/lib/store';
import { Fold, Intro, Panes, Screen, Section, Todo } from '@/components/common/bits';
import { Button } from '@/components/ui/button';

const QUESTIONS = [
  ['Can DevDrop see my Google or Microsoft password?', 'No. You sign in on their own page in your browser. DevDrop only gets a key to your files, which is encrypted on this computer.'],
  ['It asks me to sign in again', 'Google and Microsoft end a sign-in after a password change, or when it wasn\'t used for months. Choose Sign in next to the connection. Your files aren\'t affected.'],
  ['How do I open a Google Doc or Sheet?', 'It opens in your browser, because it only exists in Google Drive. Right-click it to download it as a Word or Excel file.'],
  ['The server doesn\'t accept my token', 'Use AUTH_TOKEN, not UPLOAD_TOKEN, and copy all of it. After changing it on the server, DevDrop has to be restarted there.'],
  ['It says the server needs a secure address', 'Over plain http://, anyone on the same network could read your token. Set up HTTPS on the server and use its https:// address. Only a server on this very computer may do without.'],
  ['It asks for a token again', 'Tokens and sign-ins are locked to your Windows account on this computer. After moving the DevDrop folder to another computer, give each one once more.'],
  ['I deleted something by mistake', 'Open Files, choose the connection, then Trash, and put it back. It stays there for 30 days. For OneDrive, the link opens its recycle bin on the web.'],
  ['Who can open my files?', 'Anyone who has the link of a file can open it, but nobody can list your files without a token. On the server, RANDOM_NAMES=true makes links that can\'t be guessed.'],
  ['I lost a computer', 'Open Files, choose the server, then Computers, and remove it. It\'s shut out right away.'],
  ['Where is everything kept?', 'In the data folder next to DevDrop.exe. To move DevDrop, quit it and move the whole folder.'],
  ['How do I quit?', 'Closing the window leaves DevDrop running next to the clock. Use the power button at the top, or right-click the icon and choose Quit. You can change this in Settings.'],
];

export function Help() {
  return (
    <Screen>
      <Intro title={<>How it <span className="text-to">works</span></>} art="help">DevDrop runs on this computer and talks to your clouds and servers directly. Nothing goes through anyone else.</Intro>
      <Panes cols="1fr 1fr">
        <Section title="Set up your own server">
          <Todo items={['Install Node.js 22 or newer on the server.', 'Download DevDrop there and run npm install, then npm run setup. It makes your tokens.', 'Give it a domain name with HTTPS. The guide shows how, with Nginx and Certbot.', 'Run npm start, then connect to it from here.']} />
          <div><Button asChild variant="outline"><a href={`${AUTHOR.project}#readme`} target="_blank" rel="noreferrer" aria-label={`Read the guide, ${opens()}`}>Read the guide<ArrowUpRight aria-hidden="true" /></a></Button></div>
        </Section>
        <Section title="Questions"><div>{QUESTIONS.map(([q, a]) => <div key={q} className="-mt-px"><Fold title={q}><p>{a}</p></Fold></div>)}</div></Section>
      </Panes>
    </Screen>
  );
}
