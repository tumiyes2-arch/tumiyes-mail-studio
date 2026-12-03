import { useEffect, useMemo, useState } from 'react'
import { Mail, Users, Settings, Send, Sparkles, ArrowLeft, CheckCircle2 } from 'lucide-react'

type Contact = { id: string; name: string; email: string; status: string }
type Message = { id: string; email: string; name: string; subject: string; body: string; approved: boolean; status: 'Draft'|'Approved'|'Opened — not confirmed sent'|'Sent confirmed'|'Needs attention' }
type Page = 'Campaign'|'Contacts'|'Sending'|'Settings'

function parseEmails(value:string) {
  const entries=value.split(/[\n,;\t]+/).map(x=>x.trim()).filter(Boolean)
  const seen=new Set<string>()
  return entries.filter(email=>{const key=email.toLowerCase();if(!/^\S+@\S+\.\S+$/.test(key)||seen.has(key))return false;seen.add(key);return true}).map(email=>({email,name:''}))
}

export default function App() {
  const [page,setPage]=useState<Page>('Campaign')
  const [authenticated,setAuthenticated]=useState(false)
  const [authChecking,setAuthChecking]=useState(true)
  const [password,setPassword]=useState('')
  const [loginError,setLoginError]=useState('')
  const [notice,setNotice]=useState('')
  const [apiReady,setApiReady]=useState(false)
  const [aiReady,setAiReady]=useState(false)
  const [contacts,setContacts]=useState<Contact[]>([])
  const [emailList,setEmailList]=useState('')
  const [instruction,setInstruction]=useState('')
  const [consentConfirmed,setConsentConfirmed]=useState(false)
  const [generating,setGenerating]=useState(false)
  const [generationProgress,setGenerationProgress]=useState(0)
  const [messages,setMessages]=useState<Message[]>(()=>{try{return JSON.parse(sessionStorage.getItem('tms-messages')||'[]')}catch{return []}})
  const [search,setSearch]=useState('')
  const [approvedAll,setApprovedAll]=useState(false)
  const [queueIndex,setQueueIndex]=useState(()=>Number(sessionStorage.getItem('tms-queue-index')||0))
  const [awaitingConfirmation,setAwaitingConfirmation]=useState(()=>sessionStorage.getItem('tms-awaiting-confirmation')==='true')
  const [filter,setFilter]=useState('All')

  async function load(){
    try{
      const [health,ai,c]=await Promise.all([fetch('/api/health'),fetch('/api/ai/status'),fetch('/api/contacts')])
      setApiReady(health.ok)
      if(ai.ok){const data=await ai.json();setAiReady(Boolean(data.configured))}
      if(c.ok)setContacts(await c.json())
    }catch{setApiReady(false);setAiReady(false)}
  }
  useEffect(()=>{sessionStorage.setItem('tms-messages',JSON.stringify(messages))},[messages])
  useEffect(()=>{sessionStorage.setItem('tms-queue-index',String(queueIndex))},[queueIndex])
  useEffect(()=>{sessionStorage.setItem('tms-awaiting-confirmation',String(awaitingConfirmation))},[awaitingConfirmation])
  useEffect(()=>{fetch('/api/auth/session').then(r=>r.json()).then(d=>{if(d.authenticated){setAuthenticated(true);load()}}).catch(()=>{}).finally(()=>setAuthChecking(false))},[])
  async function signIn(e:React.FormEvent){e.preventDefault();setLoginError('');try{const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password})});const d=await r.json();if(!r.ok){setLoginError(d.error||'Sign in failed');return}setAuthenticated(true);setPassword('');load()}catch{setLoginError('Could not reach the app server.')}}
  async function signOut(){await fetch('/api/auth/logout',{method:'POST'});setAuthenticated(false);setContacts([]);setMessages([])}
  async function importRecipients(){
    const parsed=parseEmails(emailList)
    if(!parsed.length){setNotice('Paste valid email addresses first.');return}
    if(!consentConfirmed){setNotice('Please confirm that every recipient has agreed to receive these emails.');return}
    const r=await fetch('/api/contacts/import',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({contacts:parsed.map(x=>({...x,optedIn:true}))})})
    const d=await r.json()
    if(!r.ok){setNotice(d.error||'Could not import recipients.');return}
    await load()
    setNotice(`Added ${d.imported} recipients. ${d.duplicates} duplicates skipped; ${d.invalid} invalid addresses skipped.`)
  }
  async function generate(){
    const recipients=parseEmails(emailList)
    if(!recipients.length){setNotice('Paste valid email addresses first.');return}
    if(recipients.length>160){setNotice('This batch is limited to 160 email addresses.');return}
    if(!instruction.trim()){setNotice('Write the main instruction for the AI first.');return}
    if(!consentConfirmed){setNotice('Confirm that every recipient has agreed to receive these emails.');return}
    if(!aiReady){setNotice('AI is not configured yet. No paid fallback is available.');return}
    const imported=await fetch('/api/contacts/import',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({contacts:recipients.map(x=>({...x,optedIn:true}))})})
    const importResult=await imported.json()
    if(!imported.ok){setNotice(importResult.error||'Could not save recipients before generation.');return}
    await load()
    setGenerating(true);setGenerationProgress(0);setMessages([]);setApprovedAll(false);setPage('Campaign')
    const created:Message[]=[]
    for(let i=0;i<recipients.length;i++){
      try{
        const r=await fetch('/api/ai/generate-one',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({instruction,recipient:recipients[i]})})
        const d=await r.json()
        if(!r.ok){setNotice(d.error||`Stopped at recipient ${i+1}. No email was sent.`);break}
        created.push({id:`${recipients[i].email}-${i}`,email:recipients[i].email,name:'',subject:d.subject,body:d.body,approved:false,status:'Draft'})
        setMessages([...created]);setGenerationProgress(i+1)
      }catch{setNotice(`Connection problem at recipient ${i+1}. Generated messages are kept; retry the remaining recipients later.`);break}
    }
    setGenerating(false)
    if(created.length)setNotice(`Generated ${created.length} of ${recipients.length} messages. Review them, then use Approve All.`)
  }
  function editMessage(id:string,patch:Partial<Message>){setMessages(items=>items.map(m=>m.id===id?{...m,...patch}:m))}
  const approved=useMemo(()=>messages.filter(m=>m.approved),[messages])
  const queue=useMemo(()=>approved.filter(m=>m.status!=='Sent confirmed'),[approved])
  const current=queue[queueIndex]
  const visible=messages.filter(m=>(filter==='All'||m.status===filter)&&(!search||m.email.toLowerCase().includes(search.toLowerCase())||m.subject.toLowerCase().includes(search.toLowerCase())))
  function approveAll(){setMessages(items=>items.map(m=>({...m,approved:true,status:m.status==='Draft'?'Approved':m.status})));setApprovedAll(true);setNotice(`Approved all ${messages.length} messages. You can now enter the sending screen.`)}
  function openCurrent(){
    if(!current)return
    if(awaitingConfirmation){
      const next=queue.find(item=>item.id!==current.id)
      const updated=messages.map(m=>m.id===current.id?{...m,status:'Sent confirmed' as const}:next&&m.id===next.id?{...m,status:'Opened — not confirmed sent' as const}:m)
      sessionStorage.setItem('tms-messages',JSON.stringify(updated))
      setMessages(updated)
      setQueueIndex(0)
      if(next){
        sessionStorage.setItem('tms-awaiting-confirmation','true')
        setAwaitingConfirmation(true)
        const href=`mailto:${encodeURIComponent(next.email)}?subject=${encodeURIComponent(next.subject)}&body=${encodeURIComponent(next.body)}`
        window.location.href=href
      }else{
        sessionStorage.setItem('tms-awaiting-confirmation','false')
        setAwaitingConfirmation(false)
        setNotice('All approved messages have been confirmed. Sending queue complete.')
      }
      return
    }
    const updated=messages.map(m=>m.id===current.id?{...m,status:'Opened — not confirmed sent' as const}:m)
    sessionStorage.setItem('tms-messages',JSON.stringify(updated))
    sessionStorage.setItem('tms-awaiting-confirmation','true')
    setMessages(updated)
    setAwaitingConfirmation(true)
    const href=`mailto:${encodeURIComponent(current.email)}?subject=${encodeURIComponent(current.subject)}&body=${encodeURIComponent(current.body)}`
    window.location.href=href
  }
  function enterSending(){if(!approved.length){setNotice('Use Approve All before entering sending mode.');return}setQueueIndex(0);setAwaitingConfirmation(false);setPage('Sending')}
  function clearCampaign(){if(generating)return;setMessages([]);sessionStorage.removeItem('tms-messages');setApprovedAll(false);setQueueIndex(0);setAwaitingConfirmation(false);sessionStorage.removeItem('tms-awaiting-confirmation');sessionStorage.removeItem('tms-queue-index');setEmailList('');setNotice('Current campaign cleared. Previously stored contacts and sent history are not deleted.')}
  if(authChecking)return <div className="auth-screen"><div className="auth-card"><h1>Tumiyes Mail Studio</h1><p>Checking secure session…</p></div></div>
  if(!authenticated)return <div className="auth-screen"><form className="auth-card" onSubmit={signIn}><div className="auth-mark"><Mail size={25}/></div><h1>Tumiyes Mail Studio</h1><p>Sign in to your private email workspace.</p><label>Owner password<input type="password" autoComplete="current-password" required value={password} onChange={e=>setPassword(e.target.value)} placeholder="Enter app password"/></label>{loginError&&<p className="auth-error">{loginError}</p>}<button className="primary">Sign in securely</button><small>Keep your password private.</small></form></div>
  return <div className="shell"><aside className="sidebar"><div className="brand"><span className="brand-icon"><Mail/></span><span><b>Tumiyes</b><small>MAIL STUDIO</small></span></div><p className="nav-caption">WORKSPACE</p>{(['Campaign','Contacts','Sending','Settings'] as Page[]).map((p,i)=><button key={p} className={page===p?'nav active':'nav'} onClick={()=>p==='Sending'&&approved.length===0?setNotice('Approve your generated messages first.'):setPage(p)}>{[<Sparkles/>,<Users/>,<Send/>,<Settings/>][i]}{p}</button>)}<div className="side-bottom"><span className={apiReady?'dot online':'dot'}/>{apiReady?'Backend connected':'Backend offline'}</div></aside>
  <main className="main"><header><div><span className="muted">Workspace /</span> {page}</div><div className="profile">TI <span>Tumiyes</span><button className="secondary signout" onClick={signOut}>Sign out</button></div></header>
  <section className="content"><div className="heading"><div><small>EMAIL WORKSPACE</small><h1>{page==='Campaign'?'Create personalised emails':page}</h1><p>Prepare your messages, review them together, then hand them to Gmail Go.</p></div><span className={aiReady?'pill green':'pill'}>{aiReady?'AI connected':'AI setup needed'}</span></div>
  {page==='Campaign'&&<><div className="panel"><h3>1. Campaign control centre</h3><label>Paste recipient email addresses (one per line, or comma-separated)<textarea rows={6} value={emailList} onChange={e=>setEmailList(e.target.value)} placeholder={'store@example.com\nhello@example.org'}/></label><p className="hint">{parseEmails(emailList).length} valid unique email addresses detected. Maximum 160 per generation batch.</p><label>Main instruction for AI<textarea rows={5} value={instruction} onChange={e=>setInstruction(e.target.value)} placeholder="Example: Introduce my e-commerce services in a natural, professional way. Ask whether they ship directly to customers in the USA or Europe. Do not invent facts about the recipient."/></label><label className="approval"><input type="checkbox" checked={consentConfirmed} onChange={e=>setConsentConfirmed(e.target.checked)}/> I confirm every recipient has agreed to receive these emails and will honour opt-outs.</label><div className="send-controls"><button className="secondary" onClick={importRecipients} disabled={generating}>Save recipients to contacts</button><button className="primary" onClick={generate} disabled={generating||!aiReady}>{generating?'Generating…':'Generate personalised messages'} <Sparkles size={15}/></button></div>{generating&&<p className="hint">Generated {generationProgress} messages so far. Processing one recipient at a time to avoid oversized AI requests.</p>}</div>
  {messages.length>0&&<div className="panel preview-panel"><div className="review-heading"><div><h3>2. Generated messages ({messages.length})</h3><p className="hint">Edit any message you want. Approval is one action for the entire batch.</p></div><button className="primary" onClick={approveAll} disabled={generating}>Approve All ({messages.length})</button></div><div className="send-controls"><input aria-label="Search messages" placeholder="Search recipient or subject" value={search} onChange={e=>setSearch(e.target.value)}/><select value={filter} onChange={e=>setFilter(e.target.value)}><option>All</option><option>Draft</option><option>Approved</option><option>Opened — not confirmed sent</option><option>Sent confirmed</option></select></div>{visible.map(m=><article className="preview-item" key={m.id}><div className="preview-head"><div><b>{m.email}</b><small>{m.status}</small></div><span className="tag">{m.approved?'Approved':'Not approved'}</span></div><label>Subject<input value={m.subject} onChange={e=>editMessage(m.id,{subject:e.target.value})}/></label><label>Message<textarea rows={5} value={m.body} onChange={e=>editMessage(m.id,{body:e.target.value})}/></label></article>)}<div className="send-controls"><button className="primary" disabled={!approved.length||generating} onClick={enterSending}>Continue to sending ({approved.length} approved)</button><button className="secondary" onClick={clearCampaign} disabled={generating}>Clear campaign</button></div></div>}</>}
  {page==='Sending'&&<div className="panel send-screen"><div className="review-heading"><div><h3>Gmail Go sending queue</h3><p className="hint">Keep this page open. The same button stays in the same position.</p></div><button className="secondary" onClick={()=>{setPage('Campaign')}}><ArrowLeft size={14}/> Back to review</button></div><div className="queue-count">{queue.length} messages remaining</div>{current?<><div className="queue-recipient"><small>CURRENT RECIPIENT</small><strong>{current.email}</strong><span>{current.subject}</span><p className="hint">{awaitingConfirmation?'After sending in Gmail Go, return here and tap the same button to confirm and open the next message.':'Tap to open this message in Gmail Go with the recipient, subject and body filled in.'}</p></div><button className="queue-button" onClick={openCurrent}>{awaitingConfirmation?'Confirm Sent & Open Next Email':'Open Next Email'} <Send size={18}/></button><p className="hint">Important: opening Gmail Go does not prove the email was sent. The next message advances only after you confirm.</p></>:<div className="queue-recipient"><CheckCircle2 size={30}/><strong>All approved messages are confirmed.</strong><button className="secondary" onClick={()=>setPage('Campaign')}>Return to campaign</button></div>}</div>}
  {page==='Contacts'&&<div className="panel"><h3>Saved contacts ({contacts.length})</h3><p className="hint">Only recipients marked Subscribed are eligible for AI generation. Pending contacts are not included.</p>{contacts.map(c=><div className="list-row" key={c.id}><div><b>{c.name||'Name not supplied'}</b><small>{c.email}</small></div><span className="tag">{c.status}</span></div>)}</div>}
  {page==='Settings'&&<div className="panel"><h3>Service status</h3><p>Backend: {apiReady?'Connected':'Not connected'}</p><p>AI generation: {aiReady?'Configured':'Not configured'}</p><p className="hint">Gmail accounts are not connected to this website. Messages are handed to Gmail Go through your phone email app. Cloudflare AI credentials must be configured by the owner on the hosting service. No automatic paid fallback is enabled.</p></div>}
  </section><footer>© 2026 Tumiyes Mail Studio <span>Prepared carefully ✦</span></footer></main>{notice&&<button className="toast" onClick={()=>setNotice('')}>{notice} · close</button>}</div>
}
