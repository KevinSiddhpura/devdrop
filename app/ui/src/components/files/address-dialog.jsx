// The domain that links of a server begin with. The server's own address keeps working next to it.
import { useEffect, useState } from 'react';
import { Copy } from 'lucide-react';
import { api, showError, tell } from '@/lib/store';
import { touch } from '@/lib/files';
import { Act, ErrorNote, Field, Note, Segments, Todo } from '@/components/common/bits';
import { Dots } from '@/components/common/pixels';
import { FormDialog, Out } from '@/components/connections/dialogs';
import { Button } from '@/components/ui/button';
import { DialogColumns } from '@/components/ui/dialog';

const day = (iso) => new Date(iso).toLocaleDateString(undefined, { dateStyle: 'long' });
/** For a server that does HTTPS itself. It can only get a certificate that browsers know by changing the domain's records. */
function Cloudflare({ domain, token, onToken }) {
  return (
    <div className="grid gap-4">
      <Todo items={[
        <span>At Cloudflare, open <Out to="https://dash.cloudflare.com/profile/api-tokens">API Tokens</Out>, choose Create Token, then the template Edit zone DNS.</span>,
        `Under Zone Resources, choose ${domain.trim() ? 'the domain above' : 'your domain'}. Then create the token and copy it.`,
        'Paste it here. DevDrop adds the record, gets a free certificate from Let\'s Encrypt, and renews it by itself.',
      ]} />
      <Field label="Cloudflare token" type="password" hint="It stays on your server, and can only change this domain's records." value={token} onChange={(e) => onToken(e.target.value)} />
    </div>
  );
}

/** For a domain that stays at any other provider. DuckDNS holds the record that changes with every certificate. */
function DuckDns({ name, token, onName, onToken }) {
  return (
    <div className="grid gap-4">
      <p>Your domain stays where it is. DuckDNS, a free service, only holds the record that proves it's yours each time the certificate is renewed. Without it, visitors see a warning in their browser first.</p>
      <Todo items={[
        <span>Sign in at <Out to="https://www.duckdns.org">DuckDNS</Out> and add a new name there, only for this.</span>,
        'Type that name here, and paste the token from the top of that page.',
      ]} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name at DuckDNS" placeholder="my-files" value={name} onChange={(e) => onName(e.target.value)} />
        <Field label="DuckDNS token" type="password" hint="It stays on your server." value={token} onChange={(e) => onToken(e.target.value)} />
      </div>
    </div>
  );
}

function Entry({ type, name, value }) {
  const copy = (text) => navigator.clipboard.writeText(text).then(() => tell('Copied'), () => tell('Select it to copy it'));
  return (
    <dl className="grid grid-cols-[auto_1fr] items-center gap-x-6 gap-y-2 border p-4">
      <dt className="text-muted-foreground">Type</dt><dd>{type}</dd>
      {[['Name', name], ['Value', value]].map(([label, text]) => [
        <dt key={label} className="text-muted-foreground">{label}</dt>,
        <dd key={`${label} itself`} className="flex items-center gap-3"><code className="min-w-0 select-all wrap-anywhere">{text}</code><Button type="button" size="sm" variant="outline" aria-label={`Copy the ${label.toLowerCase()} of the ${type} record`} onClick={() => copy(text)}><Copy aria-hidden="true" />Copy</Button></dd>,
      ])}
    </dl>
  );
}

export function AddressDialog({ id, name, onClose }) {
  const [now, setNow] = useState(null);
  const [error, setError] = useState(null);
  const [domain, setDomain] = useState('');
  const [token, setToken] = useState('');
  const [duck, setDuck] = useState('');
  const [records, setRecords] = useState('cloudflare');
  useEffect(() => { api('address', { id }).then((a) => { setNow(a); if (a.certificate?.way === 'duckdns') setRecords('other'); if (a.own) setDomain(a.url.replace('https://', '')); }, setError); }, [id]);
  // Older servers don't say anything about certificates, and one behind a web server gets them there.
  const certificate = now?.certificate;
  const host = domain.trim().toLowerCase().replace(/^https:\/\//, '').split(/[:/]/)[0];
  const has = Boolean(certificate?.host) && host === certificate.host;
  const setup = !has || Boolean(certificate.problem); // Whether there's something to do for a certificate.
  const cloudflare = Boolean(certificate) && records === 'cloudflare';
  const any = records === 'other' && Boolean(certificate?.ways?.includes('duckdns'));
  const proof = cloudflare ? token.trim() && { token } : any && token.trim() && duck.trim() && { token, duck };
  const save = async () => {
    const next = await api('address/use', { id, domain, ...proof });
    touch();
    tell(next.trusted ? 'Links use your domain now' : 'Links use your domain now, but browsers show a warning first');
  };
  const back = async () => { await api('address/use', { id, domain: null }); touch(); tell('Links use the server\'s address again'); onClose(); };
  return (
    <FormDialog size="lg" way={records} title={`Domain for links of ${name}`} about="Links can begin with a domain or subdomain of yours, such as files.example.com. Links you gave away before keep working." yes="Check and use it" busyText={proof ? 'Getting a certificate. This can take two minutes…' : 'Checking. This can take a minute…'} ready={Boolean(now && domain.trim() && (has || proof || (!cloudflare && !(any && (duck.trim() || token.trim())))))} onSave={save} onClose={onClose}>
      {!now && !error && <Dots />}
      <ErrorNote error={error} />
      {now && <DialogColumns className={setup ? undefined : '@3xl:grid-cols-1'}><div>
        <p>Links begin with <strong className="wrap-anywhere">{now.url}</strong> now.{now.own && <> <Act type="button" size="sm" variant="outline" className="ml-2" onError={showError} onAct={back}>Use the server's address again</Act></>}</p>
        {now.near && <Note title="This server can only be reached from its own network" detail="Its links don't open anywhere else, and a domain doesn't change that." />}
        <Field label="Your domain or subdomain" placeholder="files.example.com" autoFocus value={domain} onChange={(e) => setDomain(e.target.value)} />
        {has && <Note title={`Its certificate is valid until ${day(certificate.until)}`} detail={certificate.problem ? `Renewing it didn't work: ${certificate.problem.detail || `${certificate.way === 'duckdns' ? 'DuckDNS' : 'Cloudflare'} doesn\'t accept the token any more, or the record is gone.`} Paste a new token below.` : 'It renews by itself.'} />}
        {certificate && setup && <div className="grid gap-2"><p>Where are the domain's DNS records?</p><Segments label="Where the domain's DNS records are" value={records} onChange={(next) => { setRecords(next); setToken(''); }} options={[['cloudflare', 'At Cloudflare'], ['other', 'Somewhere else']]} /></div>}
      </div>{setup && <div>
        {cloudflare && <Cloudflare domain={domain} token={token} onToken={setToken} />}
        {certificate && !cloudflare && !any && <Note title="Browsers will show a warning first" detail="Update DevDrop on the server to get a certificate for a domain at any provider. Run sudo devdrop update there, or type upgrade in the console of its panel." />}
        {any && <DuckDns name={duck} token={token} onName={setDuck} onToken={setToken} />}
        {!cloudflare && <div className="grid gap-3"><p className="font-medium">{any ? 'Where your domain\'s records are, add these two' : 'Where you bought the domain, add this DNS record first'}</p>
          <Entry type={now.target.type} name={host || 'files.example.com'} value={now.target.value} />
          {any && <Entry type="CNAME" name={`_acme-challenge.${host || 'files.example.com'}`} value={`${duck.trim().toLowerCase().replace(/\.duckdns\.org$/, '') || 'my-files'}.duckdns.org`} />}
          <p className="text-sm text-muted-foreground">Many providers only want the part of the name in front of your domain, such as <code>files</code>{any && <> and <code>_acme-challenge.files</code></>}.{now.target.type === 'CNAME' && ' Some don\'t allow CNAME for the domain itself. Use a subdomain then.'}</p>
        </div>}
      </div>}</DialogColumns>}
    </FormDialog>
  );
}
