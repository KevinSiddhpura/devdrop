// The domain that links of a server begin with. The server's own address keeps working next to it.
import { useEffect, useState } from 'react';
import { Copy } from 'lucide-react';
import { api, showError, tell } from '@/lib/store';
import { touch } from '@/lib/files';
import { Act, ErrorNote, Field, Note } from '@/components/common/bits';
import { Dots } from '@/components/common/pixels';
import { FormDialog } from '@/components/connections/dialogs';
import { Button } from '@/components/ui/button';

export function AddressDialog({ id, name, onClose }) {
  const [now, setNow] = useState(null);
  const [error, setError] = useState(null);
  const [domain, setDomain] = useState('');
  useEffect(() => { api('address', { id }).then((a) => { setNow(a); if (a.own) setDomain(a.url.replace('https://', '')); }, setError); }, [id]);
  const save = async () => {
    const next = await api('address/use', { id, domain });
    touch();
    tell(next.trusted ? 'Links use your domain now' : 'Links use your domain now, but browsers show a warning first');
  };
  const back = async () => { await api('address/use', { id, domain: null }); touch(); tell('Links use the server\'s address again'); onClose(); };
  const copy = () => navigator.clipboard.writeText(now.target.value).then(() => tell('Copied'), () => tell('Select it to copy it'));
  return (
    <FormDialog title={`Domain for links of ${name}`} about="Links can begin with a domain or subdomain of yours, such as files.example.com. Links you gave away before keep working." yes="Check and use it" busyText="Checking. This can take a minute…" ready={Boolean(now && domain.trim())} onSave={save} onClose={onClose}>
      {!now && !error && <Dots />}
      <ErrorNote error={error} />
      {now && <>
        <p>Links begin with <strong className="wrap-anywhere">{now.url}</strong> now.{now.own && <> <Act type="button" size="sm" variant="outline" className="ml-2" onError={showError} onAct={back}>Use the server's address again</Act></>}</p>
        {now.near && <Note title="This server can only be reached from its own network" detail="Its links don't open anywhere else, and a domain doesn't change that." />}
        <Field label="Your domain or subdomain" placeholder="files.example.com" autoFocus value={domain} onChange={(e) => setDomain(e.target.value)} />
        <div className="grid gap-3"><p className="font-medium">Where you bought the domain, add this DNS record first</p>
          <dl className="grid grid-cols-[auto_1fr] items-center gap-x-6 gap-y-2 border p-4">
            <dt className="text-muted-foreground">Type</dt><dd>{now.target.type}</dd>
            <dt className="text-muted-foreground">Name</dt><dd>The part in front of your domain, such as <code>files</code>. For the domain itself, <code>@</code></dd>
            <dt className="text-muted-foreground">Value</dt><dd className="flex flex-wrap items-center gap-3"><code className="select-all wrap-anywhere">{now.target.value}</code><Button type="button" size="sm" variant="outline" onClick={copy}><Copy aria-hidden="true" />Copy</Button></dd>
          </dl>
          {now.target.type === 'CNAME' && <p className="text-sm text-muted-foreground">Some providers don't allow CNAME for the domain itself. Use a subdomain then, or an A record with the server's IP address.</p>}
        </div>
      </>}
    </FormDialog>
  );
}
