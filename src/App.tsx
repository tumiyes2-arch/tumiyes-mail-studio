import { useEffect, useRef, useState } from 'react'
import { Mail, Users, BarChart3, Settings, Plus, Send, Menu } from 'lucide-react'

type Contact = { id: string; name: string; email: string; status: string }
type Campaign = { id: string; name: string; subject: string; body: string; status: string; sent: number; opens: number; clicks: number; senderAccountId?: string }
type GmailAccount = { id: string; email: string; connectedAt: string }
type PreviewMessage = { contactId: string; name: string; email: string; subject: string; body: string; approved: boolean }

function parseCSV(text:string): string[][] {
  const rows:string[][]=[]; let row:string[]=[]; let cell=''; let quoted=false
  for(let i=0;i<text.length;i++){
    const ch=text[i]
    if(ch==='"' && quoted && text[i+1]==='"'){cell+='"';i++}
    else if(ch==='"') quoted=!quoted
    else if(ch===',' && !quoted){row.push(cell.trim());cell=''}
    else if((ch==='\n'||ch==='\r') && !quoted){
      if(ch==='\r'&&text[i+1]==='\n')i++
      row.push(cell.trim());cell=''
      if(row.some(value=>value!==''))rows.push(row)
      row=[]
    } else cell+=ch
  }
  row.push(cell.trim());if(row.some(value=>value!==''))rows.push(row)
  return rows
}

export default function App() {
  const [page, setPage] = useState('Overview')
  const [authenticated, setAuthenticated] = useState(false)
  const [authChecking, setAuthChecking] = useState(true)
  const [loginPassword, setLoginPassword] = useState('')
  const [loginError, setLoginError] = useState('')
  const [contacts, setContacts] = useState<Contact[]>([])
  const [campaigns, setCampaigns] = useState<Campaign[]>([])
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [contactConsent, setContactConsent] = useState(false)
  const [campaignName, setCampaignName] = useState('')
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [notice, setNotice] = useState('')
  const [apiReady, setApiReady] = useState(false)
  const [gmailAccounts, setGmailAccounts] = useState<GmailAccount[]>([])
  const [gmailConfigured, setGmailConfigured] = useState(false)
  const [senderAccountId, setSenderAccountId] = useState('')
  const [previews, setPreviews] = useState<PreviewMessage[]>([])
  const [sendDelay, setSendDelay] = useState('30')
  const [sending, setSending] = useState(false)
  const [paused, setPaused] = useState(false)
  const [sendStatuses, setSendStatuses] = useState<Record<string,string>>({})
  const pauseRef = useRef(false)
  const stopRef = useRef(false)

  async function load() {
    try {
      const [c, m, h, g] = await Promise.all([fetch('/api/contacts'), fetch('/api/campaigns'), fetch('/api/health'), fetch('/api/gmail/status')])
      if (c.ok && m.ok) { setContacts(await c.json()); setCampaigns(await m.json()) }
      if (g.ok) { const data = await g.json(); setGmailAccounts(data.accounts || []); setGmailConfigured(Boolean(data.configured)); setSenderAccountId(current => current || data.accounts?.[0]?.id || '') }
      setApiReady(h.ok)
    } catch { setApiReady(false) }
  }
  useEffect(() => { fetch('/api/auth/session').then(r=>r.json()).then(data=>{if(data.authenticated){setAuthenticated(true);load()}}).catch(()=>{}).finally(()=>setAuthChecking(false)) }, [])
  async function signIn(e:React.FormEvent) {
    e.preventDefault();setLoginError('')
    try { const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:loginPassword})});const data=await r.json();if(!r.ok){setLoginError(data.error||'Sign in failed');return}setAuthenticated(true);setLoginPassword('');load() }
    catch {setLoginError('Could not reach the app server. Try again.')}
  }
  async function signOut() { await fetch('/api/auth/logout',{method:'POST'});setAuthenticated(false);setGmailAccounts([]);setContacts([]);setCampaigns([]);setPreviews([]) }
  async function connectGmail() {
    const r = await fetch('/api/gmail/connect')
    const data = await r.json()
    if (r.ok && data.url) window.location.href = data.url
    else setNotice(data.error || 'Could not start Gmail connection')
  }
  async function disconnectGmail(id: string) {
    const r = await fetch('/api/gmail/accounts/' + encodeURIComponent(id), { method: 'DELETE' })
    if (r.ok) { setNotice('Gmail account disconnected'); load() } else setNotice('Could not disconnect account')
  }
  function generatePreviews() {
    const eligible = contacts.filter(contact => contact.status === 'Subscribed')
    setPreviews(eligible.map(contact => ({contactId:contact.id,name:contact.name,email:contact.email,subject:subject.split('{{name}}').join(contact.name),body:body.split('{{name}}').join(contact.name).split('{{email}}').join(contact.email),approved:false})))
    setNotice(eligible.length ? `Generated ${eligible.length} message previews for review` : 'No subscribed contacts to preview')
  }
  function updatePreview(index:number, patch:Partial<PreviewMessage>) { setPreviews(items=>items.map((item,i)=>i===index?{...item,...patch}:item)) }
  async function startSending() {
    const approved = previews.filter(item => item.approved)
    if (!senderAccountId || approved.length===0 || sending) return
    stopRef.current = false; pauseRef.current = false; setPaused(false); setSending(true)
    let completed = 0
    for (const item of approved) {
      while (pauseRef.current && !stopRef.current) await new Promise(resolve=>setTimeout(resolve,250))
      if (stopRef.current) break
      setSendStatuses(current=>({...current,[item.contactId]:'Sending'}))
      try {
        const response = await fetch('/api/gmail/send-one',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({accountId:senderAccountId,to:item.email,subject:item.subject,text:item.body})})
        const data = await response.json()
        setSendStatuses(current=>({...current,[item.contactId]:response.ok?'Sent':'Failed'}))
        if (!response.ok) setNotice(data.error || `Could not send to ${item.email}`)
      } catch { setSendStatuses(current=>({...current,[item.contactId]:'Failed'})) }
      completed++
      if (completed<approved.length && !stopRef.current) await new Promise(resolve=>setTimeout(resolve,Math.max(10,Number(sendDelay))*1000))
    }
    setSending(false); setPaused(false); pauseRef.current=false
    setNotice(stopRef.current?'Sending stopped':`Sending finished. Processed ${completed} approved messages.`)
  }
  async function importCSV(file?:File) {
    if(!file)return
    if(!file.name.toLowerCase().endsWith('.csv')){setNotice('Please choose a CSV file.');return}
    try {
      const rows=parseCSV((await file.text()).replace(String.fromCharCode(65279),''))
      if(rows.length<2){setNotice('The CSV needs a header row and at least one contact.');return}
      const headers=rows[0].map(value=>value.toLowerCase().replace(/[^a-z]/g,''))
      const nameIndex=headers.indexOf('name'), emailIndex=headers.indexOf('email')
      const consentIndex=headers.findIndex(value=>['consent','optedin','subscribed','permission'].includes(value))
      if(nameIndex<0||emailIndex<0){setNotice('CSV headers must include name and email.');return}
      const contacts=rows.slice(1).map(row=>({name:row[nameIndex]||'',email:row[emailIndex]||'',optedIn:consentIndex>=0 && ['yes','true','1','subscribed','optedin'].includes((row[consentIndex]||'').toLowerCase().replace(/[\\s_-]/g,''))}))
      const response=await fetch('/api/contacts/import',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({contacts})})
      const data=await response.json()
      if(!response.ok){setNotice(data.error||'CSV import failed');return}
      setNotice('Imported '+data.imported+' contacts. '+data.duplicates+' duplicates skipped; '+data.invalid+' invalid rows skipped.')
      load()
    } catch {setNotice('Could not read this CSV file. Please check its format.')}
  }

  async function addContact(e: React.FormEvent) {
    e.preventDefault()
    const r = await fetch('/api/contacts', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({name,email,optedIn:contactConsent}) })
    if (r.ok) { setName(''); setEmail(''); setContactConsent(false); setNotice('Contact added'); load() } else setNotice('Could not add contact')
  }
  async function addCampaign(e: React.FormEvent) {
    e.preventDefault()
    const r = await fetch('/api/campaigns', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({name:campaignName,subject,body,senderAccountId}) })
    if (r.ok) { setCampaignName(''); setSubject(''); setBody(''); setNotice('Campaign saved as draft'); load() } else setNotice('Could not save campaign')
  }
  if(authChecking) return <div className="auth-screen"><div className="auth-card"><h1>Tumiyes Mail Studio</h1><p>Checking your secure session…</p></div></div>
  if(!authenticated) return <div className="auth-screen"><form className="auth-card" onSubmit={signIn}><div className="auth-mark"><Mail size={25}/></div><h1>Tumiyes Mail Studio</h1><p>Sign in to your private email workspace.</p><label>Owner password<input type="password" autoComplete="current-password" required value={loginPassword} onChange={e=>setLoginPassword(e.target.value)} placeholder="Enter your app password"/></label>{loginError&&<p className="auth-error">{loginError}</p>}<button className="primary" type="submit">Sign in securely</button><small>Your workspace is private. Do not share your password.</small></form></div>
  return <div className="shell">
    <aside className="sidebar"><div className="brand"><span className="brand-icon"><Mail/></span><span><b>Tumiyes</b><small>MAIL STUDIO</small></span></div>
      <p className="nav-caption">WORKSPACE</p>
      {['Overview','Campaigns','Contacts','Analytics','Settings'].map((p,i)=><button key={p} className={page===p?'nav active':'nav'} onClick={()=>setPage(p)}>{[<BarChart3/>,<Send/>,<Users/>,<BarChart3/>,<Settings/>][i]}{p}</button>)}
      <div className="side-bottom"><span className={apiReady?'dot online':'dot'}></span>{apiReady?'Backend connected':'Backend not connected'}</div>
    </aside>
    <main className="main"><header><div><span className="muted">Workspace /</span> {page}</div><div className="profile">TI <span>Tumiyes</span><button className="secondary signout" onClick={signOut}>Sign out</button></div></header>
      <section className="content"><div className="heading"><div><small>EMAIL WORKSPACE</small><h1>{page==='Overview'?'Good to see you again.':page}</h1><p>Manage your audience and create meaningful email campaigns.</p></div><span className={apiReady?'pill green':'pill'}>{apiReady?'API connected':'API offline'}</span></div>
      {page==='Overview' && <>
        <div className="hero"><div><small>YOUR EMAIL WORKSPACE</small><h2>Make every message count.</h2><p>Build your audience, prepare campaigns and keep your communication organized.</p><button onClick={()=>setPage('Campaigns')}>Create a campaign <Plus size={16}/></button></div><Mail size={76}/></div>
        <div className="stats"><article><Users/><small>CONTACTS</small><strong>{contacts.length}</strong></article><article><Mail/><small>CAMPAIGNS</small><strong>{campaigns.length}</strong></article><article><Send/><small>EMAILS SENT</small><strong>{campaigns.reduce((n,c)=>n+(c.sent||0),0)}</strong></article><article><BarChart3/><small>AVG. OPENS</small><strong>—</strong></article></div>
        <div className="panel"><h3>Recent campaigns</h3><CampaignList campaigns={campaigns}/></div>
      </>}
      {page==='Campaigns' && <>
        <div className="columns">
          <div className="panel"><h3>Create a campaign</h3><form onSubmit={addCampaign}>
            <label>Campaign name<input required value={campaignName} onChange={e=>setCampaignName(e.target.value)} placeholder="December newsletter"/></label>
            <label>Sending Gmail account<select required value={senderAccountId} onChange={e=>setSenderAccountId(e.target.value)}><option value="">Choose a connected Gmail account</option>{gmailAccounts.map(a=><option key={a.id} value={a.id}>{a.email}</option>)}</select></label>
            <label>Email subject<input required value={subject} onChange={e=>setSubject(e.target.value)} placeholder="Your subject line"/></label>
            <label>Email content<textarea rows={7} value={body} onChange={e=>setBody(e.target.value)} placeholder="Write your email here. Use {{name}} to personalize."/></label>
            <button className="primary">Save draft</button>
            <button type="button" className="secondary" onClick={generatePreviews}>Generate personalized previews</button>
            <p className="hint">Connect a Gmail account in Settings first. Only subscribed contacts are included in previews.</p>
          </form></div>
          <div className="panel"><h3>Your campaigns</h3><CampaignList campaigns={campaigns}/></div>
        </div>
        {previews.length>0 && <div className="panel preview-panel"><h3>Personalized message review ({previews.length})</h3><p className="hint">Review and edit each message. Only approved messages are included in the sending queue.</p><div className="send-controls"><label>Delay between emails<select value={sendDelay} onChange={e=>setSendDelay(e.target.value)} disabled={sending}><option value="10">10 seconds</option><option value="30">30 seconds</option><option value="60">60 seconds</option><option value="120">120 seconds</option></select></label><button className="primary" disabled={sending || !previews.some(item=>item.approved) || !senderAccountId} onClick={startSending}>Send approved messages ({previews.filter(item=>item.approved).length})</button>{sending && <><button className="secondary" onClick={()=>{pauseRef.current=!pauseRef.current;setPaused(pauseRef.current)}}>{paused?'Resume':'Pause'}</button><button className="secondary" onClick={()=>{stopRef.current=true;pauseRef.current=false;setPaused(false)}}>Stop</button></>}</div>{previews.map((item,index)=><div className="preview-item" key={item.contactId}><div className="preview-head"><div><b>{item.name}</b><small>{item.email} · {sendStatuses[item.contactId] || (item.approved ? "Approved" : "Not approved")}</small></div><label className="approval"><input type="checkbox" checked={item.approved} onChange={e=>updatePreview(index,{approved:e.target.checked})}/> Approve</label></div><label>Subject<input value={item.subject} onChange={e=>updatePreview(index,{subject:e.target.value})}/></label><label>Message<textarea rows={4} value={item.body} onChange={e=>updatePreview(index,{body:e.target.value})}/></label></div>)}</div>}
      </>}
      {page==='Contacts' && <><div className="panel"><h3>Import contacts from CSV</h3><p className="hint">Use a CSV file with columns <b>name</b> and <b>email</b>. Add an optional <b>consent</b> column with “yes” only for people who agreed to receive emails. Without clear consent, contacts are imported as Pending and will not be included in previews.</p><input type="file" accept=".csv,text/csv" onChange={e=>{importCSV(e.target.files?.[0]);e.currentTarget.value=''}}/></div><div className="columns"><div className="panel"><h3>Add a contact</h3><form onSubmit={addContact}><label>Full name<input required value={name} onChange={e=>setName(e.target.value)} placeholder="Contact name"/></label><label>Email address<input required type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="name@example.com"/></label><label className="approval"><input type="checkbox" checked={contactConsent} onChange={e=>setContactConsent(e.target.checked)}/> This person agreed to receive emails</label><button className="primary">Add contact</button></form><p className="hint">Only add people who have agreed to receive your emails.</p></div><div className="panel"><h3>Contact list ({contacts.length})</h3>{contacts.length===0?<p className="hint">Your contacts will appear here.</p>:contacts.map(c=><div className="list-row" key={c.id}><b>{c.name}</b><span>{c.email}</span></div>)}</div></div></>}\n      {page==='Analytics' && <div className="panel"><h3>Campaign performance</h3><p className="hint">Actual open and click tracking is not connected yet. Summary values are based on campaign data stored by the app.</p><CampaignList campaigns={campaigns}/></div>}
      {page==='Settings' && <div className="columns"><div className="panel"><h3>Gmail accounts</h3><p className="hint">Connect Gmail accounts securely through Google. You can add or disconnect accounts here and choose a sender later when preparing a campaign.</p><button className="primary" onClick={connectGmail}>Connect a Gmail account</button>{!gmailConfigured && <p className="hint">Google OAuth setup is still required on the hosting service before this button can connect an account.</p>}</div><div className="panel"><h3>Connected accounts ({gmailAccounts.length})</h3>{gmailAccounts.length===0?<p className="hint">No Gmail accounts connected yet.</p>:gmailAccounts.map(a=><div className="list-row" key={a.id}><b>{a.email}</b><button className="tag" onClick={()=>disconnectGmail(a.id)}>Disconnect</button></div>)}</div></div>}
      </section><footer>© 2026 Tumiyes Mail Studio <span>Built for meaningful connections ✦</span></footer>
    </main>{notice&&<button className="toast" onClick={()=>setNotice('')}>{notice} · close</button>}
  </div>
}
function CampaignList({campaigns}:{campaigns:Campaign[]}) {
  if (!campaigns.length) return <p className="hint">No campaigns yet. Create your first draft to get started.</p>
  return <div>{campaigns.map(c=><div className="list-row" key={c.id}><div><b>{c.name}</b><small>{c.subject}</small></div><span className="tag">{c.status}</span></div>)}</div>
}
