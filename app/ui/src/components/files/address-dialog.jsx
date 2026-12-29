// The domain that links of a server begin with. The server's own address keeps working next to it.
import { useEffect, useState } from 'react';
import { Copy } from 'lucide-react';
import { api, showError, tell } from '@/lib/store';
import { touch } from '@/lib/files';
import { Act, ErrorNote, Field, Note, Segments, Todo } from '@/components/common/bits';
import { Dots } from '@/components/common/pixels';
import { FormDialog, Out } from '@/components/connections/dialogs';
import { Button } from '@/components/ui/button';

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

export function AddressDialog({ id, name, onClose }) {
  const [now, setNow] = useState(null);
  const [error, setError] = useState(null);
  const [domain, setDomain] = useState('');
  const [token, setToken] = useState('');
  const [records, setRecords] = useState('cloudflare');
  useEffect(() => { api('address', { id }).then((a) => { setNow(a); if (a.own) setDomain(a.url.replace('https://', '')); }, setError); }, [id]);
  // Older servers don't say anything about certificates, and one behind a web server gets them there.
  const certificate = now?.certificate;
  const has = Boolean(certificate?.host) && domain.trim().toLowerCase().replace(/^https:\/\//, '').split(/[:/]/)[0] === certificate.host;
  const cloudflare = Boolean(certificate) && records === 'cloudflare';
  const save = async () => {
    const next = await api('address/use', { id, domain, ...(cloudflare && token.trim() && { token }) });
    touch();
    tell(next.trusted ? 'Links use your domain now' : 'Links use your domain now, but browsers show a warning first');
  };
  const back = async () => { await api('address/use', { id, domain: null }); touch(); tell('Links use the server\'s address again'); onClose(); };
  const copy = () => navigator.clipboard.writeText(now.target.value).then(() => tell('Copied'), () => tell('Select it to copy it'));
  return (
    <FormDialog title={`Domain for links of ${name}`} about="Links can begin with a domain or subdomain of yours, such as files.example.com. Links you gave away before keep working." yes="Check and use it" busyText={cloudflare && token.trim() ? 'Getting a certificate. This can take two minutes…' : 'Checking. This can take a minute…'} ready={Boolean(now && domain.trim() && (!cloudflare || has || token.trim()))} onSave={save} onClose={onClose}>
      {!now && !error && <Dots />}
      <ErrorNote error={error} />
      {now && <>
        <p>Links begin with <strong className="wrap-anywhere">{now.url}</strong> now.{now.own && <> <Act type="button" size="sm" variant="outline" className="ml-2" onError={showError} onAct={back}>Use the server's address again</Act></>}</p>
        {now.near && <Note title="This server can only be reached from its own network" detail="Its links don't open anywhere else, and a domain doesn't change that." />}
        <Field label="Your domain or subdomain" placeholder="files.example.com" autoFocus value={domain} onChange={(e) => setDomain(e.target.value)} />
        {has && <Note title={`Its certificate is valid until ${day(certificate.until)}`} detail={certificate.problem ? `Renewing it didn't work: ${certificate.problem.detail || 'Cloudflare doesn\'t accept the token any more.'} Paste a new token below.` : 'It renews by itself.'} />}
        {certificate && (!has || certificate.problem) && <div className="grid gap-2"><p>Where are the domain's DNS records?</p><Segments label="Where the domain's DNS records are" value={records} onChange={setRecords} options={[['cloudflare', 'At Cloudflare'], ['other', 'Somewhere else']]} /></div>}
        {cloudflare && (!has || certificate.problem) && <Cloudflare domain={domain} token={token} onToken={setToken} />}
        {certificate && !cloudflare && <Note title="Browsers will show a warning first" detail="Without Cloudflare, this server can't get a certificate for your domain. You can move the domain's DNS there for free." />}
        {!cloudflare && <div className="grid gap-3"><p className="font-medium">Where you bought the domain, add this DNS record first</p>
          <dl className="grid grid-cols-[auto_1fr] items-center gap-x-6 gap-y-2 border p-4">
            <dt className="text-muted-foreground">Type</dt><dd>{now.target.type}</dd>
            <dt className="text-muted-foreground">Name</dt><dd>The part in front of your domain, such as <code>files</code>. For the domain itself, <code>@</code></dd>
            <dt className="text-muted-foreground">Value</dt><dd className="flex flex-wrap items-center gap-3"><code className="select-all wrap-anywhere">{now.target.value}</code><Button type="button" size="sm" variant="outline" onClick={copy}><Copy aria-hidden="true" />Copy</Button></dd>
          </dl>
          {now.target.type === 'CNAME' && <p className="text-sm text-muted-foreground">Some providers don't allow CNAME for the domain itself. Use a subdomain then, or an A record with the server's IP address.</p>}
        </div>}
      </>}
    </FormDialog>
  );
}
