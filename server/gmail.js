import { Router } from 'express'
import { google } from 'googleapis'
import crypto from 'node:crypto'
import { store } from './store.js'

const router = Router()
const pendingStates = new Map()
const scopes = ['https://www.googleapis.com/auth/gmail.send','https://www.googleapis.com/auth/userinfo.email']

function configured(){return Boolean(process.env.GOOGLE_CLIENT_ID&&process.env.GOOGLE_CLIENT_SECRET&&process.env.GOOGLE_REDIRECT_URI&&process.env.TOKEN_ENCRYPTION_KEY)}
function oauthClient(){
  if(!configured()) throw new Error('Gmail connection is not configured. Add the Google OAuth environment variables.')
  return new google.auth.OAuth2(process.env.GOOGLE_CLIENT_ID,process.env.GOOGLE_CLIENT_SECRET,process.env.GOOGLE_REDIRECT_URI)
}
function encrypt(value){
  const key=Buffer.from(process.env.TOKEN_ENCRYPTION_KEY,'hex')
  if(key.length!==32) throw new Error('TOKEN_ENCRYPTION_KEY must be a 32-byte (64-character) hexadecimal key.')
  const iv=crypto.randomBytes(12)
  const cipher=crypto.createCipheriv('aes-256-gcm',key,iv)
  const encrypted=Buffer.concat([cipher.update(value,'utf8'),cipher.final()])
  return [iv.toString('hex'),cipher.getAuthTag().toString('hex'),encrypted.toString('hex')].join(':')
}
function decrypt(value){
  const [iv,tag,data]=value.split(':')
  const key=Buffer.from(process.env.TOKEN_ENCRYPTION_KEY,'hex')
  if(key.length!==32) throw new Error('TOKEN_ENCRYPTION_KEY is invalid.')
  const decipher=crypto.createDecipheriv('aes-256-gcm',key,Buffer.from(iv,'hex'))
  decipher.setAuthTag(Buffer.from(tag,'hex'))
  return Buffer.concat([decipher.update(Buffer.from(data,'hex')),decipher.final()]).toString('utf8')
}

router.get('/status',async(req,res)=>res.json({configured:configured(),accounts:(await store.googleAccounts()).map(({id,email,connectedAt})=>({id,email,connectedAt}))}))
router.get('/connect',(req,res)=>{
  try{
    const state=crypto.randomBytes(24).toString('hex')
    pendingStates.set(state,Date.now())
    for(const [key,time] of pendingStates) if(Date.now()-time>10*60*1000) pendingStates.delete(key)
    const client=oauthClient()
    const url=client.generateAuthUrl({access_type:'offline',prompt:'consent select_account',include_granted_scopes:true,scope:scopes,state})
    res.json({url})
  }catch(error){res.status(503).json({error:error.message})}
})
router.get('/callback',async(req,res)=>{
  const state=String(req.query.state||'')
  const issued=pendingStates.get(state)
  pendingStates.delete(state)
  if(!issued||Date.now()-issued>10*60*1000)return res.status(400).send('The Gmail authorization request expired. Return to Tumiyes Mail Studio and try again.')
  if(req.query.error)return res.status(400).send('Google authorization was not completed. You can close this page.')
  try{
    const client=oauthClient()
    const {tokens}=await client.getToken(String(req.query.code||''))
    client.setCredentials(tokens)
    const oauth2=google.oauth2({version:'v2',auth:client})
    const profile=await oauth2.userinfo.get()
    const email=String(profile.data.email||'').toLowerCase()
    if(!email||!tokens.refresh_token)return res.status(400).send('Google did not return the required account details. Try connecting again and approve access.')
    const existing=(await store.googleAccounts()).find(a=>a.email===email)
    await store.saveGoogleAccount({id:existing?.id||crypto.randomUUID(),email,refreshToken:encrypt(tokens.refresh_token),connectedAt:new Date().toISOString()})
    res.redirect('/?gmail=connected')
  }catch(error){res.status(500).send('Could not finish Gmail connection. Return to the app and try again.')}
})
router.post('/send-one',async(req,res)=>{
  try{
    const {accountId,to,subject,text:bodyText}=req.body||{}
    if(!accountId||!to||!String(to).includes('@')||!subject||!bodyText)
      return res.status(400).json({error:'Choose a Gmail account and provide a valid recipient, subject and message.'})
    const contact=(await store.contacts()).find(c=>String(c.email).toLowerCase()===String(to).toLowerCase())
    if(!contact||contact.status!=='Subscribed')return res.status(403).json({error:'This recipient is not marked as subscribed. Only contacts with recorded permission can be sent email.'})
    const account=(await store.googleAccounts()).find(a=>a.id===accountId)
    if(!account)return res.status(404).json({error:'The selected Gmail account is not connected.'})
    const client=oauthClient()
    client.setCredentials({refresh_token:decrypt(account.refreshToken)})
    const gmail=google.gmail({version:'v1',auth:client})
    const clean=(value)=>String(value).replace(/[\r\n]+/g,' ').trim()
    const lines=[
      `To: ${clean(to)}`,
      `From: ${clean(account.email)}`,
      `Subject: ${clean(subject)}`,
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=utf-8',
      'Content-Transfer-Encoding: base64',
      '',
      Buffer.from(String(bodyText),'utf8').toString('base64')
    ]
    const raw=Buffer.from(lines.join('\r\n')).toString('base64url')
    const sent=await gmail.users.messages.send({userId:'me',requestBody:{raw}})
    res.json({ok:true,messageId:sent.data.id,from:account.email,to})
  }catch(error){
    res.status(502).json({error:'Gmail could not send this message. Check the connection, account permissions and Gmail sending limits.'})
  }
})
router.delete('/accounts/:id',async(req,res)=>{
  await store.deleteGoogleAccount(req.params.id)
  res.json({ok:true})
})

export default router
