import express from 'express'
import cors from 'cors'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { Resend } from 'resend'
import { store } from './store.js'
import gmailRouter from './gmail.js'

const app=express()
const PORT=process.env.PORT||3001
const __dirname=path.dirname(fileURLToPath(import.meta.url))
app.use(cors())
app.use(express.json({limit:'1mb'}))

function parseCookies(header=''){
  try{return Object.fromEntries(header.split(';').map(part=>part.trim().split('=').map(decodeURIComponent)).filter(pair=>pair.length===2))}catch{return {}}
}
function signSession(payload){
  const encoded=Buffer.from(JSON.stringify(payload)).toString('base64url')
  const signature=crypto.createHmac('sha256',process.env.APP_SESSION_SECRET).update(encoded).digest('base64url')
  return encoded+'.'+signature
}
function validSession(token){
  try{
    const [encoded,signature]=String(token||'').split('.')
    if(!encoded||!signature||!process.env.APP_SESSION_SECRET)return false
    const expected=crypto.createHmac('sha256',process.env.APP_SESSION_SECRET).update(encoded).digest()
    const actual=Buffer.from(signature,'base64url')
    if(actual.length!==expected.length||!crypto.timingSafeEqual(actual,expected))return false
    const payload=JSON.parse(Buffer.from(encoded,'base64url').toString('utf8'))
    return payload.exp>Date.now()
  }catch{return false}
}
const loginAttempts=new Map()
app.post('/api/auth/login',(req,res)=>{
  const ip=req.ip||'unknown'
  const attempt=loginAttempts.get(ip)||{count:0,blockedUntil:0}
  if(attempt.blockedUntil>Date.now())return res.status(429).json({error:'Too many sign-in attempts. Wait 15 minutes and try again.'})
  const supplied=String(req.body?.password||'')
  const expected=String(process.env.APP_PASSWORD||'')
  if(expected.length<12||String(process.env.APP_SESSION_SECRET||'').length<32)return res.status(503).json({error:'Owner login is not configured securely. Set APP_PASSWORD (at least 12 characters) and APP_SESSION_SECRET (at least 32 characters).'})
  const a=Buffer.from(supplied),b=Buffer.from(expected)
  if(a.length!==b.length||!crypto.timingSafeEqual(a,b)){
    attempt.count++
    if(attempt.count>=5){attempt.blockedUntil=Date.now()+15*60*1000;attempt.count=0}
    loginAttempts.set(ip,attempt)
    return res.status(401).json({error:'Incorrect password.'})
  }
  loginAttempts.delete(ip)
  const token=signSession({exp:Date.now()+12*60*60*1000})
  res.cookie('tumiyes_session',token,{httpOnly:true,sameSite:'lax',secure:process.env.NODE_ENV==='production',maxAge:12*60*60*1000,path:'/'})
  res.json({ok:true})
})
app.get('/api/auth/session',(req,res)=>{
  const token=parseCookies(req.headers.cookie||'').tumiyes_session
  res.json({authenticated:validSession(token)})
})
app.post('/api/auth/logout',(req,res)=>{
  res.clearCookie('tumiyes_session',{httpOnly:true,sameSite:'lax',secure:process.env.NODE_ENV==='production',path:'/'})
  res.json({ok:true})
})
app.use('/api',(req,res,next)=>{
  if(req.path==='/health'||req.path==='/auth/login'||req.path==='/auth/session'||req.path==='/gmail/callback')return next()
  const token=parseCookies(req.headers.cookie||'').tumiyes_session
  if(!validSession(token))return res.status(401).json({error:'Please sign in to use Tumiyes Mail Studio.'})
  next()
})

app.get('/api/health',(req,res)=>res.json({ok:true,service:'Tumiyes Mail Studio',persistentStorage:store.persistent}))
app.use('/api/gmail',gmailRouter)
app.get('/api/contacts',async(req,res)=>res.json(await store.contacts()))
app.post('/api/contacts',async(req,res)=>{
  const {id,name,email,optedIn=false}=req.body||{}
  if(!name||!email||!String(email).includes('@'))return res.status(400).json({error:'A valid name and email are required.'})
  const item=await store.addContact({id:id||crypto.randomUUID(),name:String(name).slice(0,120),email:String(email).toLowerCase().slice(0,254),status:optedIn===true?'Subscribed':'Pending'})
  res.status(201).json(item)
})
app.delete('/api/contacts/:id',async(req,res)=>{await store.deleteContact(req.params.id);res.json({ok:true})})
app.post('/api/contacts/import',async(req,res)=>{
  const rows=Array.isArray(req.body?.contacts)?req.body.contacts:[]
  if(!rows.length)return res.status(400).json({error:'No contact rows were supplied.'})
  if(rows.length>500)return res.status(400).json({error:'Import is limited to 500 rows at a time.'})
  const known=new Set((await store.contacts()).map(c=>String(c.email).toLowerCase()))
  let imported=0,duplicates=0,invalid=0
  for(const row of rows){
    const name=String(row?.name||'').trim().slice(0,120)
    const email=String(row?.email||'').trim().toLowerCase().slice(0,254)
    const at=email.indexOf('@')
    if(!name||at<1||!email.slice(at+1).includes('.')||email.endsWith('.')){invalid++;continue}
    if(known.has(email)){duplicates++;continue}
    const optedIn=row?.optedIn===true
    await store.addContact({id:crypto.randomUUID(),name,email,status:optedIn?'Subscribed':'Pending'})
    known.add(email);imported++
  }
  res.status(200).json({imported,duplicates,invalid})
})

app.get('/api/campaigns',async(req,res)=>res.json(await store.campaigns()))
app.post('/api/campaigns',async(req,res)=>{
  const {id,name,subject,body='',status='Draft',senderAccountId=''}=req.body||{}
  if(!name||!subject)return res.status(400).json({error:'Campaign name and subject are required.'})
  const item=await store.addCampaign({id:id||crypto.randomUUID(),name,subject,body,status,senderAccountId,sent:0,opens:0,clicks:0})
  res.status(201).json(item)
})
app.post('/api/send-campaign',async(req,res)=>{
  if(!process.env.RESEND_API_KEY)return res.status(503).json({error:'Email delivery is not configured yet. Add RESEND_API_KEY as a private server environment variable.'})
  const {campaignId,subject,body,senderName='Tumiyes Mail Studio',senderEmail}=req.body||{}
  if(!senderEmail||!senderEmail.includes('@'))return res.status(400).json({error:'A valid sender email is required.'})
  const recipients=(await store.contacts()).filter(c=>c.status==='Subscribed')
  if(!recipients.length)return res.status(400).json({error:'There are no subscribed contacts to send to.'})
  const resend=new Resend(process.env.RESEND_API_KEY)
  let sent=0
  const failures=[]
  for(const contact of recipients){
    const personalized=String(body||'').replaceAll('{{name}}',contact.name).replace(/\n/g,'<br/>')
    const result=await resend.emails.send({from:`${senderName} <${senderEmail}>`,to:contact.email,subject,html:`<div style="font-family:Arial,sans-serif;line-height:1.7;color:#202b40">${personalized}</div>`})
    if(result.error)failures.push({email:contact.email,error:result.error.message})
    else sent++
  }
  await store.updateCampaign(campaignId,{status:sent?'Sent':'Draft',sent})
  res.json({sent,failed:failures.length,failures:failures.slice(0,5)})
})
const dist=path.join(process.cwd(),'dist')
app.use(express.static(dist))
app.get('*',(req,res)=>res.sendFile(path.join(dist,'index.html'),err=>{if(err)res.status(404).send('Build the frontend first with npm run build.')}))
store.init().then(()=>app.listen(PORT,'0.0.0.0',()=>console.log(`Tumiyes Mail Studio server listening on ${PORT}`))).catch(error=>{console.error('Database initialization failed:',error.message);process.exit(1)})