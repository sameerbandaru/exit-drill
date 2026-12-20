import { compare } from './compare'
import { download } from './archive'
import './personal.css'

export function setupComparison() {
  const modal=document.createElement('dialog')
  modal.id='personal'
  modal.setAttribute('aria-labelledby','personal-title')
  modal.innerHTML=`
    <div class="ticket-top"><span class="eyebrow">Private check · This device only</span><button id="dismiss" class="secondary">Close</button></div>
    <h2 id="personal-title">Compare your files</h2>
    <p>Choose original files, then their exported copies. We match exact filenames and check every byte. Nothing goes to the reviewer or server.</p>
    <label>1. Original files<input type="file" multiple id="originals"></label>
    <label>2. Exported copies<input type="file" multiple id="copies"></label>
    <label class="empty-set"><input type="checkbox" id="none"> No copies recovered</label><p class="note">Up to 100 files per set, 50 MB combined. Choose individual files, not a ZIP. Results clear when you close this window.</p>
    <div class="actions"><button id="compare" class="primary">Compare files</button><button id="report" class="secondary" hidden>Save report</button></div>
    <p id="summary" role="status"></p><ul id="results"></ul>`
  document.body.append(modal)
  const get=(id:string)=>modal.querySelector<HTMLElement>('#'+id)!
  const run=get('compare') as HTMLButtonElement
  const save=get('report')
  const summary=get('summary')
  const list=get('results')
  const inputs=Array.from(modal.querySelectorAll<HTMLInputElement>('input[type=file]'))
  let version=0
  function clear(){
    version++
    save.hidden=true
    save.onclick=null
    run.disabled=false
    summary.textContent=''
    list.replaceChildren()
  }
  const none=get('none') as HTMLInputElement
  inputs[0].onchange=clear
  inputs[1].onchange=()=>{clear();if(inputs[1].files?.length)none.checked=false}
  none.onchange=()=>{clear();if(none.checked)inputs[1].value=''}
  document.querySelector<HTMLElement>('#personal-open')!.onclick=()=>modal.showModal()
  get('dismiss').onclick=()=>modal.close()
  modal.onclose=()=>{clear();none.checked=false;for(const input of inputs)input.value=''}
  run.onclick=async()=>{
    clear()
    const request=version
    const [a,b]=inputs.map(input=>Array.from(input.files??[]))
    if(!a.length||(!b.length&&!none.checked)){summary.textContent='Choose originals and copies, or confirm no copies were recovered.';return}
    run.disabled=true
    summary.textContent='Checking files…'
    try {
      const rows=await compare(a,b)
      if(request!==version)return
      const counts=['matched','changed','missing','extra'].map(status=>rows.filter(r=>r.result===status).length+' '+status)
      summary.textContent=counts.join(' · ')
      for(const row of rows){
        const li=document.createElement('li')
        const name=document.createElement('bdi')
        name.textContent=row.name
        const tag=document.createElement('strong')
        tag.textContent=row.result
        li.dataset.result=row.result
        li.append(name,tag)
        list.appendChild(li)
      }
      save.hidden=false
      save.onclick=()=>download('file-comparison.json',JSON.stringify({algorithm:'SHA-256',scope:'Selected files only. Local comparison, not a signed receipt.',files:rows},null,2))
    } catch {
      if(request===version)summary.textContent='Check for repeated names in either set, unreadable files or files over the limit.'
    } finally{if(request===version)run.disabled=false}
  }
}


