import {setupComparison} from './personal'
import './style.css'
import {check, checkFile, download, expectedHash, initialArchive, sampleText} from './archive'
import {readEvidence, invite, live, subscribe, write, type Snapshot, type State} from './sync'
import {signal} from './signal'

const q = <T extends HTMLElement = HTMLElement>(s:string) => document.querySelector<T>(s)!
const app = q('#app')
app.innerHTML = `
<header><div class="brand"><svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true"><path fill="currentColor" d="M0 0h23v7H7v18h16v7H0zM10 13h12V8l10 8-10 8v-5H10z"/></svg>Exit Drill</div><span class="mode">${live?'Convex sync':'Local tabs only'}</span><button id="personal-open">Compare your files</button><a class="invite" target="_blank" rel="noopener noreferrer">Open reviewer tab ↗</a></header>
<main>
<div class="intro"><div class="eyebrow">Portability test / 01 &nbsp; • &nbsp; Sample workspace</div><h1>Can you leave your help desk?</h1><p>Simulate switching off the old system. Find out what your export left behind.</p></div>
<div id="notice" role="status"></div>
<div class="stage" hidden></div>
<section class="research">
<details><summary>Why a link isn't a backup</summary><p>Zendesk says its ticket JSON export contains links to attachments. A link can stop working after access ends. This drill uses a fictional ticket, not your Zendesk data.</p>
<a href="https://support.zendesk.com/hc/en-us/articles/4408821088282-How-can-I-download-all-attachments-in-a-ticket" target="_blank" rel="noreferrer">Read the Zendesk article ↗</a>
<button class="secondary" id="source" ${live?'':'hidden'}>View Firecrawl evidence</button><p id="quote" role="status">${live?'':'Firecrawl evidence is available only in a configured demo.'}</p></details>
<details><summary>Drill history</summary><p>Only results and times are shared. Files stay in your browser. Anyone with this link can participate. Tabs do not verify identity.</p><ol id="events"></ol></details>
</section>
<footer><button class="secondary" id="receipt" disabled>Download receipt</button><button class="secondary" id="new">New drill</button><small>Sample data only. No real account is disconnected.</small></footer>
</main>
<input id="file" type="file" hidden>
<dialog aria-labelledby="title"><h2 id="title">Sample agreement</h2><pre></pre><button class="secondary" id="save">Save sample file</button><button class="primary" id="close">Close</button></dialog>`
q<HTMLAnchorElement>('.invite').href=invite()
setupComparison()
const stage=q('.stage')
const notice=(text:string)=>q('#notice').textContent=text
let current:Snapshot|undefined
let pending=false
const label:Record<State,string>={ready:'Link only',missing:'Missing file',changed:'File differs',verified:'File matches',approved:'Approved'}
const button=(id:string,title:string,primary=false)=>`<button id="${id}" class="${primary?'primary':'secondary'}">${title}</button>`
function render(s:Snapshot){
  const {state,canApprove}=s
  const ready=state==='ready', done=state==='approved', matched=state==='verified'||done
  const [title,body,action,hint,summary,detail]=ready?
    ['A refund is in dispute.','The customer says you promised a full refund. Can you still open the signed agreement without the old help desk?',button('test','Simulate disconnect',true), 'This only tests the sample export.','8,000 tickets exported.','The export reports success. One attachment still needs a check.']:
    !matched?[state==='missing'?'The agreement is missing.':'That file doesn’t match.',state==='missing'?'The ticket survived. Its link points to the old help desk, but the export has no copy of the file.':'The selected bytes differ from the original. Get the exact file before closing the account.',button('restore','Restore sample & retest',true)+button('select','Check local file'), 'Try the sample file or a changed copy. Up to 1 MB.','Don’t close the account.','Download the original attachment while you still have access.']:
    done?['Recovery approved.','The sample agreement matched the original. Another tab approved the result.',button('export','Download receipt',true)+button('view','Read sample'),'Approval applies only to this sample file.','1 of 1 recovered.','This says nothing about other tickets or files.']:
    ['The agreement matches.', 'The browser compared the file with the original SHA-256 fingerprint. That checks the file, not the signatures.',(canApprove?button('approve','Approve recovery',true):'<a class="primary" id="review" target="_blank" rel="noopener noreferrer">Open reviewer tab ↗</a>')+button('view','Read sample'),canApprove?'This tab can approve the sample check.':'Another tab must approve. This is a simulation, not a sign-in.','1 of 1 recovered.','The file is back. The decision is still open.']
  const focused=stage.contains(document.activeElement)
  stage.dataset.state=state
  stage.innerHTML=`<section class="ticket"><div class="ticket-top"><span class="eyebrow">Ticket #4821</span><span class="badge">${label[state]}</span></div>
  <h2 tabindex="-1">${title}</h2><p>${body}</p>
  <div class="file"><svg width="26" height="32" viewBox="0 0 26 32" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M2 1h13l9 9v21H2zM15 1v10h9M7 17h12M7 22h8"/></svg><div><strong>refund-agreement.txt</strong><small>${matched?'Sample · SHA-256 match':state==='changed'?'SHA-256 mismatch':'External link · No local copy'}</small></div></div>
  <div class="actions">${action}</div><p class="note">${hint}</p></section>
  <aside class="monitor"><div class="eyebrow">Export report / Sample</div><div class="signal">${signal(state)}</div><h3>${summary}</h3><p>${detail}</p><div class="metric"><span>Files matched</span><strong>${matched?1:0} / 1</strong></div></aside>`
  stage.hidden=false
  if(focused)q('h2').focus({preventScroll:true})
  if(document.querySelector('#review'))q<HTMLAnchorElement>('#review').href=invite()
  q<HTMLButtonElement>('#receipt').disabled=ready
  q('#events').replaceChildren(...s.events.map(e=>{const li=document.createElement('li');li.textContent=new Date(e.at).toLocaleString()+' · '+label[e.state as State];return li}))
  if(!s.events.length)q('#events').textContent='No checks yet.'
  notice('')
}
async function apply(result:Promise<State>,rev:number){
  if(pending)return
  pending=true
  stage.setAttribute('aria-busy','true')
  try{await write(await result,rev)}catch{notice('Could not save this result. Check the latest state and try again.')}
  finally{pending=false;stage.removeAttribute('aria-busy')}
}
let uploadRevision=-1
const input=q<HTMLInputElement>('#file')
input.onchange=()=>{
  const file=input.files?.[0];input.value=''
  if(!file)return
  if(file.size>1_000_000){notice('Choose a file smaller than 1 MB.');return}
  void apply(checkFile(file),uploadRevision)
}
const modal=q<HTMLDialogElement>('dialog')
q('pre').textContent=sampleText+'\nExpected SHA-256:\n'+expectedHash
app.addEventListener('click',async e=>{
  const id=(e.target as Element).closest('button')?.id
  if(!id)return
  if(id==='new'){location.assign(location.pathname);return}
  if(id==='source'){
    const b=q<HTMLButtonElement>('#source');b.disabled=true
    const out=q('#quote');out.textContent='Loading the saved evidence…'
    try{const r=await readEvidence();out.textContent=r?'“'+r.quote+'” · Last checked '+new Date(r.at).toLocaleString():'No verified Firecrawl result yet. Read the original article above.'}
    catch{out.textContent='Could not load source evidence. Read the original article above.'}
    finally{b.disabled=false}
    return
  }
  if(id==='close'){modal.close();return}
  if(id==='save'){download('refund-agreement.txt',sampleText);return}
  if(!current||pending)return
  const rev=current.revision
  if(id==='test')void apply(check(initialArchive.text),rev)
  if(id==='restore')void apply(check(sampleText),rev)
  if(id==='select'){uploadRevision=rev;input.click()}
  if(id==='view')modal.showModal()
  if(id==='approve')void apply(Promise.resolve('approved'),rev)
  if(id==='receipt'||id==='export')download('exit-drill-'+rev+'.json',JSON.stringify({
    sample:true,ticket:4821,file:'refund-agreement.txt',expectedSha256:expectedHash,
    scope:'One synthetic attachment. Browser-reported result. Approval is by a separate tab key, not a verified person.',
    storage:live?'Convex':'local',revision:rev,state:current.state,latest50Events:current.events
  },null,2))
})
notice('Opening the drill…')
subscribe(s=>{current=s;render(s)},()=>{stage.hidden=true;current=undefined;notice('Could not load the drill. Check your connection and refresh.')})

