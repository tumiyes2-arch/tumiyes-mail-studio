import express from 'express'
import cors from 'cors'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Resend } from 'resend'
import { store } from './store.js'
import gmailRouter from './gmail.js'

const app=express()
const PORT=process.env.PORT||3001
const __dirname=path.dirname(fileURLToPath(import.meta.url))
app.use(cors())
app.use(express.json({limit:'1mb'}))
app.get('/api/health',(req,res)=>res.json({ok:true,service:'Tumiyes Mail Studio'}))
app.use('/api/gmail',gmailRouter)
app.get('/api/contacts',(req,res)=>res.json(store.contacts()))
app.post('/api/contacts',(req,res)=>{
  const {id,name,email,optedIn=false}=req.body||{}
  if(!name||!email||!String(email).includes('@'))return res.status(400).json({error:'A valid name and email are required.'})
  const item=store.addContact({id:id||crypto.randomUUID(),name:String(name).slice(0,120),email:String(email).toLowerCase().slice(0,254),status:optedIn===true?'Subscribed':'Pending'})
  res.status(201).json(item)
})
app.delete('/api/contacts/:id',(req,res)=>{store.deleteContact(req.params.id);res.json({ok:true})})
app.post('/api/contacts/import',(req,res)=>{
  const rows=Array.isArray(req.body?.contacts)?req.body.contacts:[]
  if(!rows.length)return res.status(400).json({error:'No contact rows were supplied.'})
  if(rows.length>500)return res.status(400).json({error:'Import is limited to 500 rows at a time.'})
  const known=new Set(store.contacts().map(c=>String(c.email).toLowerCase()))
  let imported=0,duplicates=0,invalid=0
  for(const row of rows){
    const name=String(row?.name||'').trim().slice(0,120)
    const email=String(row?.email||'').trim().toLowerCase().slice(0,254)
    const at=email.indexOf('@')\n    if(!name||at<1||!email.slice(at+1).includes('.')||email.endsWith('.')){invalid++;continue}
    if(known.has(email)){duplicates++;continue}
    const optedIn=row?.optedIn===true
    store.addContact({id:crypto.randomUUID(),name,email,status:optedIn?'Subscribed':'Pending'})
    known.add(email);imported++
  }
  res.status(200).json({imported,duplicates,invalid})
})

app.get('/api/campaigns',(req,res)=>res.json(store.campaigns()))
app.post('/api/campaigns',(req,res)=>{
  const {id,name,subject,body='',status='Draft',senderAccountId=''}=req.body||{}
  if(!name||!subject)return res.status(400).json({error:'Campaign name and subject are required.'})
  const item=store.addCampaign({id:id||crypto.randomUUID(),name,subject,body,status,senderAccountId,sent:0,opens:0,clicks:0})
  res.status(201).json(item)
})
app.post('/api/send-campaign',async(req,res)=>{
  if(!process.env.RESEND_API_KEY)return res.status(503).json({error:'Email delivery is not configured yet. Add RESEND_API_KEY as a private server environment variable.'})
  const {campaignId,subject,body,senderName='Tumiyes Mail Studio',senderEmail}=req.body||{}
  if(!senderEmail||!senderEmail.includes('@'))return res.status(400).json({error:'A valid sender email is required.'})
  const recipients=store.contacts().filter(c=>c.status==='Subscribed')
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
  store.updateCampaign(campaignId,{status:sent?'Sent':'Draft',sent})
  res.json({sent,failed:failures.length,failures:failures.slice(0,5)})
})
const dist=path.join(process.cwd(),'dist')
app.use(express.static(dist))
app.get('*',(req,res)=>res.sendFile(path.join(dist,'index.html'),err=>{if(err)res.status(404).send('Build the frontend first with npm run build.')}))
app.listen(PORT,'0.0.0.0',()=>console.log(`Tumiyes Mail Studio server listening on ${PORT}`))