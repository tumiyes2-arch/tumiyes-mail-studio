import { useEffect, useState } from 'react'
import { Mail, Users, BarChart3, Settings, Plus, Send, Menu } from 'lucide-react'

type Contact = { id: string; name: string; email: string; status: string }
type Campaign = { id: string; name: string; subject: string; body: string; status: string; sent: number; opens: number; clicks: number }

export default function App() {
  const [page, setPage] = useState('Overview')
  const [contacts, setContacts] = useState<Contact[]>([])
  const [campaigns, setCampaigns] = useState<Campaign[]>([])
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [campaignName, setCampaignName] = useState('')
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [notice, setNotice] = useState('')
  const [apiReady, setApiReady] = useState(false)

  async function load() {
    try {
      const [c, m, h] = await Promise.all([fetch('/api/contacts'), fetch('/api/campaigns'), fetch('/api/health')])
      if (c.ok && m.ok) { setContacts(await c.json()); setCampaigns(await m.json()) }
      setApiReady(h.ok)
    } catch { setApiReady(false) }
  }
  useEffect(() => { load() }, [])
  async function addContact(e: React.FormEvent) {
    e.preventDefault()
    const r = await fetch('/api/contacts', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({name,email}) })
    if (r.ok) { setName(''); setEmail(''); setNotice('Contact added'); load() } else setNotice('Could not add contact')
  }
  async function addCampaign(e: React.FormEvent) {
    e.preventDefault()
    const r = await fetch('/api/campaigns', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({name:campaignName,subject,body}) })
    if (r.ok) { setCampaignName(''); setSubject(''); setBody(''); setNotice('Campaign saved as draft'); load() } else setNotice('Could not save campaign')
  }
  return <div className="shell">
    <aside className="sidebar"><div className="brand"><span className="brand-icon"><Mail/></span><span><b>Tumiyes</b><small>MAIL STUDIO</small></span></div>
      <p className="nav-caption">WORKSPACE</p>
      {['Overview','Campaigns','Contacts','Analytics','Settings'].map((p,i)=><button key={p} className={page===p?'nav active':'nav'} onClick={()=>setPage(p)}>{[<BarChart3/>,<Send/>,<Users/>,<BarChart3/>,<Settings/>][i]}{p}</button>)}
      <div className="side-bottom"><span className={apiReady?'dot online':'dot'}></span>{apiReady?'Backend connected':'Backend not connected'}</div>
    </aside>
    <main className="main"><header><div><span className="muted">Workspace /</span> {page}</div><div className="profile">TI <span>Tumiyes</span></div></header>
      <section className="content"><div className="heading"><div><small>EMAIL WORKSPACE</small><h1>{page==='Overview'?'Good to see you again.':page}</h1><p>Manage your audience and create meaningful email campaigns.</p></div><span className={apiReady?'pill green':'pill'}>{apiReady?'API connected':'API offline'}</span></div>
      {page==='Overview' && <>
        <div className="hero"><div><small>YOUR EMAIL WORKSPACE</small><h2>Make every message count.</h2><p>Build your audience, prepare campaigns and keep your communication organized.</p><button onClick={()=>setPage('Campaigns')}>Create a campaign <Plus size={16}/></button></div><Mail size={76}/></div>
        <div className="stats"><article><Users/><small>CONTACTS</small><strong>{contacts.length}</strong></article><article><Mail/><small>CAMPAIGNS</small><strong>{campaigns.length}</strong></article><article><Send/><small>EMAILS SENT</small><strong>{campaigns.reduce((n,c)=>n+(c.sent||0),0)}</strong></article><article><BarChart3/><small>AVG. OPENS</small><strong>—</strong></article></div>
        <div className="panel"><h3>Recent campaigns</h3><CampaignList campaigns={campaigns}/></div>
      </>}
      {page==='Campaigns' && <div className="columns"><div className="panel"><h3>Create a campaign</h3><form onSubmit={addCampaign}><label>Campaign name<input required value={campaignName} onChange={e=>setCampaignName(e.target.value)} placeholder="December newsletter"/></label><label>Email subject<input required value={subject} onChange={e=>setSubject(e.target.value)} placeholder="Your subject line"/></label><label>Email content<textarea rows={7} value={body} onChange={e=>setBody(e.target.value)} placeholder="Write your email here. Use {{name}} to personalize."/></label><button className="primary">Save draft</button></form></div><div className="panel"><h3>Your campaigns</h3><CampaignList campaigns={campaigns}/></div></div>}
      {page==='Contacts' && <div className="columns"><div className="panel"><h3>Add a contact</h3><form onSubmit={addContact}><label>Full name<input required value={name} onChange={e=>setName(e.target.value)} placeholder="Contact name"/></label><label>Email address<input required type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="name@example.com"/></label><button className="primary">Add contact</button></form><p className="hint">Only add people who have agreed to receive your emails.</p></div><div className="panel"><h3>Contact list ({contacts.length})</h3>{contacts.length===0?<p className="hint">Your contacts will appear here.</p>:contacts.map(c=><div className="list-row" key={c.id}><b>{c.name}</b><span>{c.email}</span></div>)}</div></div>}
      {page==='Analytics' && <div className="panel"><h3>Campaign performance</h3><p className="hint">Actual open and click tracking is not connected yet. Summary values are based on campaign data stored by the app.</p><CampaignList campaigns={campaigns}/></div>}
      {page==='Settings' && <div className="panel"><h3>Email delivery setup</h3><p>Live email sending requires a verified sender address and a private RESEND_API_KEY on your hosting provider.</p><p className="hint">Never paste your API key into the public frontend or commit it to GitHub. Authentication and unsubscribe/compliance features still need to be added before bulk marketing use.</p></div>}
      </section><footer>© 2026 Tumiyes Mail Studio <span>Built for meaningful connections ✦</span></footer>
    </main>{notice&&<button className="toast" onClick={()=>setNotice('')}>{notice} · close</button>}
  </div>
}
function CampaignList({campaigns}:{campaigns:Campaign[]}) {
  if (!campaigns.length) return <p className="hint">No campaigns yet. Create your first draft to get started.</p>
  return <div>{campaigns.map(c=><div className="list-row" key={c.id}><div><b>{c.name}</b><small>{c.subject}</small></div><span className="tag">{c.status}</span></div>)}</div>
}
