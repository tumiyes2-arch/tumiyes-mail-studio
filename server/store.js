import fs from 'node:fs'
import path from 'node:path'
import pg from 'pg'

const {Pool}=pg
const dataDir=path.join(process.cwd(),'data')
const file=path.join(dataDir,'store.json')
const initial={contacts:[],campaigns:[],googleAccounts:[]}
const databaseUrl=process.env.DATABASE_URL
const pool=databaseUrl?new Pool({connectionString:databaseUrl,ssl:databaseUrl.includes('localhost')?false:{rejectUnauthorized:false},max:5,idleTimeoutMillis:30000,connectionTimeoutMillis:10000}):null
let initialized=false

function readLocal(){try{return {...initial,...JSON.parse(fs.readFileSync(file,'utf8'))}}catch{return structuredClone(initial)}}
function writeLocal(data){fs.mkdirSync(dataDir,{recursive:true});fs.writeFileSync(file,JSON.stringify(data,null,2))}
function requireLocal(){if(process.env.NODE_ENV==='production'&&!pool)throw new Error('DATABASE_URL is required in production. Configure a PostgreSQL database before starting the app.')}

async function init(){
  if(initialized)return
  if(!pool){requireLocal();initialized=true;return}
  await pool.query(`
    CREATE TABLE IF NOT EXISTS tms_contacts (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      data JSONB NOT NULL
    );
    CREATE TABLE IF NOT EXISTS tms_campaigns (
      id TEXT PRIMARY KEY,
      data JSONB NOT NULL
    );
    CREATE TABLE IF NOT EXISTS tms_google_accounts (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      data JSONB NOT NULL
    );
    CREATE INDEX IF NOT EXISTS tms_contacts_status_idx ON tms_contacts ((data->>'status'));
  `)
  initialized=true
}

async function ready(){if(!initialized)await init()}

export const store={
  persistent:Boolean(pool),
  async init(){await init()},
  async contacts(){
    await ready()
    if(!pool)return readLocal().contacts
    const result=await pool.query('SELECT data FROM tms_contacts ORDER BY (data->>\'createdAt\') DESC')
    return result.rows.map(row=>row.data)
  },
  async addContact(contact){
    await ready()
    const item={...contact,createdAt:new Date().toISOString()}
    if(!pool){const d=readLocal();d.contacts.unshift(item);writeLocal(d);return item}
    await pool.query('INSERT INTO tms_contacts(id,email,data) VALUES($1,$2,$3) ON CONFLICT(email) DO NOTHING',[item.id,item.email,item])
    const result=await pool.query('SELECT data FROM tms_contacts WHERE email=$1',[item.email])
    return result.rows[0]?.data
  },

  async updateContactStatus(email,status){
    await ready()
    const normalized=String(email).toLowerCase()
    if(!pool){
      const d=readLocal()
      d.contacts=d.contacts.map(c=>String(c.email).toLowerCase()===normalized?{...c,status}:c)
      writeLocal(d)
      return d.contacts.find(c=>String(c.email).toLowerCase()===normalized)
    }
    const result=await pool.query("UPDATE tms_contacts SET data=jsonb_set(data,'{status}',to_jsonb($2::text),true) WHERE email=$1 RETURNING data",[normalized,status])
    return result.rows[0]?.data
  },
  async deleteContact(id){
    await ready()
    if(!pool){const d=readLocal();d.contacts=d.contacts.filter(c=>c.id!==id);writeLocal(d);return}
    await pool.query('DELETE FROM tms_contacts WHERE id=$1',[id])
  },
  async campaigns(){
    await ready()
    if(!pool)return readLocal().campaigns
    const result=await pool.query('SELECT data FROM tms_campaigns ORDER BY (data->>\'createdAt\') DESC')
    return result.rows.map(row=>row.data)
  },
  async addCampaign(campaign){
    await ready()
    const item={...campaign,createdAt:new Date().toISOString()}
    if(!pool){const d=readLocal();d.campaigns.unshift(item);writeLocal(d);return item}
    await pool.query('INSERT INTO tms_campaigns(id,data) VALUES($1,$2)',[item.id,item])
    return item
  },
  async updateCampaign(id,patch){
    await ready()
    if(!pool){const d=readLocal();d.campaigns=d.campaigns.map(c=>c.id===id?{...c,...patch}:c);writeLocal(d);return d.campaigns.find(c=>c.id===id)}
    const result=await pool.query('UPDATE tms_campaigns SET data=data || $2::jsonb WHERE id=$1 RETURNING data',[id,patch])
    return result.rows[0]?.data
  },
  async googleAccounts(){
    await ready()
    if(!pool)return readLocal().googleAccounts
    const result=await pool.query('SELECT data FROM tms_google_accounts ORDER BY (data->>\'connectedAt\') ASC')
    return result.rows.map(row=>row.data)
  },
  async saveGoogleAccount(account){
    await ready()
    if(!pool){const d=readLocal();const i=d.googleAccounts.findIndex(a=>a.email===account.email);if(i>=0)d.googleAccounts[i]={...d.googleAccounts[i],...account};else d.googleAccounts.push(account);writeLocal(d);return d.googleAccounts.find(a=>a.email===account.email)}
    const result=await pool.query('INSERT INTO tms_google_accounts(id,email,data) VALUES($1,$2,$3) ON CONFLICT(email) DO UPDATE SET data=EXCLUDED.data RETURNING data',[account.id,account.email,account])
    return result.rows[0].data
  },
  async deleteGoogleAccount(id){
    await ready()
    if(!pool){const d=readLocal();d.googleAccounts=d.googleAccounts.filter(a=>a.id!==id);writeLocal(d);return}
    await pool.query('DELETE FROM tms_google_accounts WHERE id=$1',[id])
  },
  async updateGoogleAccount(id,patch){
    await ready()
    if(!pool){const d=readLocal();d.googleAccounts=d.googleAccounts.map(a=>a.id===id?{...a,...patch}:a);writeLocal(d);return d.googleAccounts.find(a=>a.id===id)}
    const result=await pool.query('UPDATE tms_google_accounts SET data=data || $2::jsonb WHERE id=$1 RETURNING data',[id,patch])
    return result.rows[0]?.data
  }
}
