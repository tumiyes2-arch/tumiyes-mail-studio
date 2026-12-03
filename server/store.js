import fs from 'node:fs'
import path from 'node:path'
const dataDir = path.join(process.cwd(), 'data')
const file = path.join(dataDir, 'store.json')
const initial = { contacts: [], campaigns: [] }
function read(){try{return JSON.parse(fs.readFileSync(file,'utf8'))}catch{return structuredClone(initial)}}
function write(data){fs.mkdirSync(dataDir,{recursive:true});fs.writeFileSync(file,JSON.stringify(data,null,2))}
export const store = {
  all(){return read()},
  contacts(){return read().contacts},
  addContact(contact){const d=read();d.contacts.unshift({...contact,createdAt:new Date().toISOString()});write(d);return d.contacts[0]},
  deleteContact(id){const d=read();d.contacts=d.contacts.filter(c=>c.id!==id);write(d)},
  campaigns(){return read().campaigns},
  addCampaign(campaign){const d=read();d.campaigns.unshift({...campaign,createdAt:new Date().toISOString()});write(d);return d.campaigns[0]},
  updateCampaign(id,patch){const d=read();d.campaigns=d.campaigns.map(c=>c.id===id?{...c,...patch}:c);write(d);return d.campaigns.find(c=>c.id===id)}
}