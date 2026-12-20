import { invoke } from '@tauri-apps/api/core'

type Account = { id: string; name: string; email: string }
type Group = { id: string; name: string; category: string; memberCount: number }
type ChatMessage = { id:string; groupId:string; senderId:string; senderName:string; body:string; createdAt:string }
type Plan = {
  id:string; groupId:string; name:string; location:string; costPerPerson:number|null; timeSlot:string|null;
  distanceMiles:number|null; traits:string[]; category:string; emoji:string; a:string; b:string
}
type Member = {
  name:string; budgetMin:number|null; budgetMax:number|null; availableSlots:string[];
  travelLimitMiles:number|null; dealBreakers:string[]
}
type Result = {
  compatible:boolean; hasDealBreakerViolation:boolean; score:number|null; summary:string;
  passedChecks:number; failedChecks:number; uncheckedChecks:number;
  categories:{name:string;status:string;passed:number;failed:number;unchecked:number;explanations:string[]}[]
}
type Preferences = {
  budgetMin:number; budgetMax:number; availableSlots:string[]; travelLimitMiles:number;
  dealBreakers:string[]; activityPreferences:string[]; foodPreferences:string[]; willingnessToCompromise:number
}

const $ = (selector:string) => document.querySelector(selector)!
const icon = (name:string) => {
  const paths:Record<string,string> = {
    home:'M3 11l9-8 9 8v10H3z', users:'M16 21v-2a4 4 0 00-8 0v2M12 11a4 4 0 100-8 4 4 0 000 8z',
    disc:'M12 3a9 9 0 100 18 9 9 0 000-18zM15 9l-2 5-5 2 2-5z',
    map:'M12 21s7-6 7-11a7 7 0 10-14 0c0 5 7 11 7 11zM12 12a2 2 0 100-4 2 2 0 000 4z',
    bell:'M6 8a6 6 0 0112 0c0 7 3 9 3 9H3s3-2 3-9M10 21h4',
    gear:'M12 15a3 3 0 100-6 3 3 0 000 6zM19 12h2M3 12h2M12 3v2M12 19v2',
    plus:'M12 5v14M5 12h14', eng:'M12 3a9 9 0 100 18 9 9 0 000-18zM12 9a3 3 0 100 6 3 3 0 000-6z',
    user:'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0',
    sun:'M12 17a5 5 0 100-10 5 5 0 000 10zM12 1v2M12 21v2M4 4l1.5 1.5M18.5 18.5L20 20M1 12h2M21 12h2',
    srch:'M11 19a8 8 0 100-16 8 8 0 000 16zM21 21l-5-5'
  }
  return `<svg class="icon" viewBox="0 0 24 24"><path d="${paths[name]}"/></svg>`
}

function readStored<T>(key:string, fallback:T):T {
  const raw=localStorage.getItem(key)
  if(raw===null)return fallback
  try{return JSON.parse(raw) as T}catch(error){
    console.error(`Unable to read saved ${key}`,error)
    return fallback
  }
}

const state = {
  route: (location.hash.slice(1) || 'landing'),
  auth:'signup',
  account:null as Account|null,
  groups:readStored<Group[]>('groupgravity-groups',[]),
  plans:readStored<Plan[]>('groupgravity-plans',[]),
  selected: new Set<string>(),
  category:'All',
  query:'',
  sort:'score',
  theme:(localStorage.getItem('groupgravity-theme') || 'dark'),
  modal:null as null|'group'|'plan'|'join'|'delete',
  activeGroupId:localStorage.getItem('groupgravity-active-group'),
  activeGroupTab:'Overview',
  activeChat:[] as ChatMessage[],
  activePlanId:null as string|null,
  mapView:'map' as 'map'|'list',
  mapPlanId:null as string|null,
  engineTab:'Compatibility',
  preferences:readStored<Preferences>('groupgravity-preferences',{budgetMin:0,budgetMax:0,availableSlots:[],travelLimitMiles:0,dealBreakers:[],activityPreferences:[],foodPreferences:[],willingnessToCompromise:0}),
  preferencesSubmitted:readStored('groupgravity-preferences-submitted',false),
  results:new Map<string,Result>()
}

const nativeAvailable = () => '__TAURI_INTERNALS__' in window
const savePlans = () => localStorage.setItem('groupgravity-plans',JSON.stringify(state.plans))
const saveGroups = () => localStorage.setItem('groupgravity-groups',JSON.stringify(state.groups))
const savePreferences = () => localStorage.setItem('groupgravity-preferences',JSON.stringify(state.preferences))
const escapeHtml = (value:string) => value.replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]||char))
const formatTimestamp = (value:string) => {
  const timestamp=/^\d+$/.test(value)?Number(value):value
  const date=new Date(timestamp)
  return Number.isNaN(date.getTime())?'':date.toLocaleString()
}

function toast(message:string) {
  document.querySelector('.toast')?.remove()
  const node=document.createElement('div');node.className='toast';node.textContent=message;document.body.append(node)
  setTimeout(()=>node.remove(),2200)
}
function ring(score:number|null,size=56) {
  if(score==null) return `<div class="ring" style="width:${size}px;height:${size}px"><span class="muted">—</span></div>`
  const dash=score*1.508
  return `<div class="ring" style="width:${size}px;height:${size}px"><svg viewBox="0 0 56 56"><circle cx="28" cy="28" r="24" stroke="var(--s2)"/><circle cx="28" cy="28" r="24" stroke="${score>=85?'var(--ok)':score>=70?'var(--ac)':'var(--warn)'}" stroke-dasharray="${dash} 200"/></svg><b>${Math.round(score)}</b></div>`
}
function avatar(name:string,color='var(--ac)',size=32) {return `<div class="avatar" style="background:${color};width:${size}px;height:${size}px">${name.trim()[0]?.toUpperCase()||'?'}</div>`}
function head(title:string,subtitle:string,actions='') {return `<div class="row wrap" style="margin-bottom:22px"><div class="sp"><h1 style="font-size:32px">${title}</h1><p class="muted">${subtitle}</p></div>${actions}</div>`}

async function calculate(plan:Plan) {
  const p=state.preferences
  const members:Member[]=state.preferencesSubmitted?[{
    name:state.account?.name||'You',
    budgetMin:p.budgetMin,
    budgetMax:p.budgetMax,
    availableSlots:p.availableSlots,
    travelLimitMiles:p.travelLimitMiles,
    dealBreakers:p.dealBreakers
  }]:[]
  if(members.length===0)return null
  if(nativeAvailable()) {
    const result=await invoke<Result>('evaluate_plan',{
      members:members.map(m=>({name:m.name,budgetMin:m.budgetMin,budgetMax:m.budgetMax,availableSlots:m.availableSlots,travelLimitMiles:m.travelLimitMiles,dealBreakers:m.dealBreakers})),
      plan:{name:plan.name,costPerPerson:plan.costPerPerson,timeSlot:plan.timeSlot,distanceMiles:plan.distanceMiles,traits:plan.traits}
    })
    state.results.set(plan.id,result);return result
  }
  const memberChecks=members.map(m=>[
    plan.costPerPerson!=null&&m.budgetMin!=null&&m.budgetMax!=null?plan.costPerPerson>=m.budgetMin&&plan.costPerPerson<=m.budgetMax:null,
    plan.timeSlot!=null&&m.availableSlots.length?m.availableSlots.includes(plan.timeSlot):null,
    plan.distanceMiles!=null&&m.travelLimitMiles!=null?plan.distanceMiles<=m.travelLimitMiles:null,
    m.dealBreakers.length?m.dealBreakers.every(d=>!plan.traits.includes(d)):null
  ])
  const checks=memberChecks.flat()
  const passed=checks.filter(value=>value===true).length
  const failed=checks.filter(value=>value===false).length
  const unchecked=checks.filter(value=>value===null).length
  const dealBreakerFailed=memberChecks.some(check=>check[3]===false)
  const result:Result={compatible:!dealBreakerFailed&&failed===0&&unchecked===0,hasDealBreakerViolation:dealBreakerFailed,score:dealBreakerFailed?49:(passed+failed?passed/(passed+failed)*100:null),passedChecks:passed,failedChecks:failed,uncheckedChecks:unchecked,categories:[],summary:dealBreakerFailed?'A mandatory deal-breaker is violated; this plan is not compatible.':failed?'The plan has constraint failures.':unchecked?'The plan is partially checked because information is missing.':'This plan passes all submitted constraints.'}
  state.results.set(plan.id,result);return result
}

function orbit() {
  const positions=[[-150,-90],[140,-110],[160,70],[-60,150],[-150,60]]
  const colors=['#7c5cff','#4d8dff','#ff7ab6','#ffb84d','#3ddc97']
  return `<div class="orbit">
    <div class="orbit-ring" style="--i:0"></div><div class="orbit-ring" style="--i:14%"></div><div class="orbit-ring" style="--i:28%"></div>
    ${positions.map((position,i)=>`<div class="orbit-dot" style="--c:${colors[i]};--x:${position[0]}px;--y:${position[1]}px"></div>`).join('')}
    <div class="orbit-core">◎</div>
  </div>`
}

function landing() {
  return `<div style="max-width:1180px;margin:auto;padding:0 20px">
    <div class="row" style="padding:18px 0"><div class="logo"><i></i>GroupGravity</div><div class="sp"></div>
      <button class="btn ghost" data-route="auth" data-auth="login">Sign in</button><button class="btn primary" data-route="auth" data-auth="signup">Get started</button>
    </div>
    <div class="hero"><div><h1>Stop negotiating. <em>Find the common ground.</em></h1><p class="muted" style="font-size:18px;margin:20px 0 28px">GroupGravity reads everyone’s budget, schedule, distance and deal-breakers, then finds plans that work for all of you.</p>    <div class="row wrap"><button class="btn primary" data-route="auth" data-auth="signup">Plan something together</button></div></div>${orbit()}</div>
    <div class="section"><h2>How it works</h2><div class="grid grid3" style="margin-top:20px">${[
      ['Everyone shares limits privately','Budget, free evenings, and travel limits stay private.'],
      ['GroupGravity finds the overlap','Compatible options are calculated from submitted constraints.'],
      ['You choose with full context','Each plan explains passes, failures, compromises, and missing information.']
    ].map((item,i)=>`<div class="card"><div class="avatar" style="background:var(--ac);margin-bottom:14px">${i+1}</div><h3 style="margin-bottom:8px">${item[0]}</h3><p class="muted">${item[1]}</p></div>`).join('')}</div></div>
  </div>`
}

function authScreen() {
  const signup=state.auth==='signup'
  const login=state.auth==='login'
  return `<div style="max-width:440px;margin:6vh auto;padding:0 16px">
    <div class="logo" style="margin-bottom:22px;justify-content:center"><i></i>GroupGravity</div>
    <form class="card" id="auth-form">
      <h2 style="margin-bottom:6px">${signup?'Create your account':login?'Welcome back':'Reset your password'}</h2>
      <p class="muted small">${nativeAvailable()?'Account data is stored in the local SQLite database.':'Browser preview stores data on this device only.'}</p>
      ${signup?`<label class="field">Name</label><input class="in" name="name" placeholder="Your name" minlength="2" required>`:''}
      ${state.auth!=='reset'?`<label class="field">Email</label><input class="in" name="email" type="email" placeholder="you@email.com" required>`:''}
      ${state.auth!=='forgot'?`<label class="field">Password</label><input class="in" name="password" type="password" minlength="10" placeholder="At least 10 characters" required>`:''}
      ${login?`<button type="button" class="btn ghost small" data-auth-switch="forgot" style="padding:10px 0">Forgot password?</button>`:''}
      <button class="btn primary" type="submit" style="width:100%;margin-top:18px">${signup?'Create account':login?'Sign in':state.auth==='forgot'?'Continue':'Save password'}</button>
      ${signup||login?`<p class="muted small" style="text-align:center;margin-top:16px">${signup?'Have an account?':'New here?'} <button type="button" class="btn ghost" data-auth-switch="${signup?'login':'signup'}" style="color:var(--ac);padding:0">${signup?'Sign in':'Create an account'}</button></p>`:''}
    </form>
  </div>`
}

function shell(content:string) {
  const nav=[['dash','home','Home'],['groups','users','Groups'],['disc','disc','Discover'],['eng','eng','Engine'],['map','map','Map'],['notes','bell','Alerts'],['set','gear','Settings']]
  const active=(route:string)=>state.route===route||(route==='groups'&&state.route==='group')||(route==='disc'&&['detail','cmp'].includes(state.route))
  return `<div class="app"><aside class="side"><div class="logo" style="padding:4px 10px 18px"><i></i>GroupGravity</div>
    ${nav.map(n=>`<button class="nav ${active(n[0])?'on':''}" data-route="${n[0]}">${icon(n[1])}${n[2]}</button>`).join('')}
    <div class="sp"></div><button class="nav" data-action="signout">${icon('user')}Sign out</button><button class="nav ${state.route==='prof'?'on':''}" data-route="prof"><div class="avatar" style="background:var(--ac);width:26px;height:26px">${state.account?.name?.[0]||'A'}</div>${state.account?.name?.split(' ')[0]||'Profile'}</button>
    </aside><div><div class="top"><button class="btn ghost hide-mobile" data-action="back">←</button><div class="row sp" style="position:relative">${icon('srch')}<input class="in" id="global-search" placeholder="Search plans, groups, people" value="${escapeHtml(state.query)}"></div><button class="btn ghost" data-action="theme" aria-label="Toggle theme">${icon('sun')}</button><button class="btn primary" data-modal="plan">${icon('plus')}<span class="hide-mobile"> New plan</span></button></div><div class="main">${content}</div></div></div>
    <nav class="bnav">${[['dash','home','Home'],['groups','users','Groups'],['disc','disc','Plans'],['map','map','Map'],['prof','user','Me']].map(n=>`<button class="${active(n[0])?'on':''}" data-route="${n[0]}">${icon(n[1])}${n[2]}</button>`).join('')}</nav>${modal()}`
}

function dashboard() {
  const activePlans=state.plans.length
  const activeGroups=state.groups.length
  return `${head(`Good ${new Date().getHours()<12?'morning':new Date().getHours()<18?'afternoon':'evening'}${state.account?', '+escapeHtml(state.account.name.split(' ')[0]):''}`,'Your groups and plans.')}
  <div class="grid grid2">
    <div class="card"><div class="row"><h2 class="sp">Plans</h2><button class="btn ghost" data-route="disc">View plans</button></div>${activePlans?`<div class="grid" style="margin-top:12px">${state.plans.slice(0,3).map(p=>planRow(p)).join('')}</div>`:`<div class="empty-state"><h3>No Active Plans</h3><p class="muted">Create a group to start planning together.</p><button class="btn primary" data-modal="plan">Create a plan</button></div>`}</div>
    <div class="card"><div class="row"><h2 class="sp">Groups</h2><button class="btn ghost" data-route="groups">View groups</button></div>${activeGroups?`<div class="grid" style="margin-top:12px">${state.groups.slice(0,3).map(g=>`<button class="card hover row" data-group="${g.id}">${avatar(g.name)}<span class="sp">${escapeHtml(g.name)}</span><span class="muted small">${g.memberCount} members</span></button>`).join('')}</div>`:`<div class="empty-state"><h3>No Active Groups</h3><p class="muted">Create a group or join one to get started.</p><button class="btn primary" data-modal="group">Create a group</button></div>`}</div>
  </div>`
}

function planRow(plan:Plan) {
  const result=state.results.get(plan.id)
  return `<div class="card hover row" style="cursor:pointer" data-plan="${plan.id}"><div class="plan-img" style="--a:${plan.a};--b:${plan.b};width:56px;height:56px;font-size:26px">${escapeHtml(plan.emoji)}</div><div class="sp"><b>${escapeHtml(plan.name)}</b><div class="muted small">${escapeHtml(plan.location)} · ${plan.costPerPerson!=null?'$'+plan.costPerPerson+' each':'Budget TBD'} · ${escapeHtml(plan.timeSlot||'Time TBD')}</div></div>${ring(result?.score??null,48)}</div>`
}

function groupsScreen() {
  const groups=state.groups.filter(group=>`${group.name} ${group.category}`.toLowerCase().includes(state.query.toLowerCase()))
  return `${head('Groups','Everyone you plan with.',`<button class="btn primary" data-modal="group">+ Create group</button>`)}
  ${groups.length?`<div class="grid grid3">${groups.map(g=>`<button class="card hover" style="cursor:pointer;text-align:left" data-group="${g.id}"><div style="font-size:34px">${g.category==='Travel'?'✈️':g.category==='Work'?'💼':'👥'}</div><h3 style="margin:10px 0 4px">${escapeHtml(g.name)}</h3><div class="muted small">${escapeHtml(g.category)} · ${g.memberCount} members</div><div class="tag" style="margin-top:14px">Open group & chat →</div></button>`).join('')}</div>`:`<div class="card empty-state"><h2>${state.query?'No matching groups':'No Active Groups'}</h2><p class="muted">${state.query?'Try another search.':'Your groups will appear here after you create or join one.'}</p>${state.query?'':'<button class="btn primary" data-modal="group">Create your first group</button>'}</div>`}`
}

function groupScreen() {
  const group=state.groups.find(g=>g.id===state.activeGroupId)
  if(!group)return `${head('Group not found','This group is no longer available.',`<button class="btn" data-route="groups">Back to groups</button>`)}`
  const tabs=['Overview','Chat','Members','Settings']
  const tabBar=`<div class="tabs">${tabs.map(tab=>`<button class="tab ${state.activeGroupTab===tab?'on':''}" data-group-tab="${tab}">${tab}</button>`).join('')}</div>`
  let content=''
  if(state.activeGroupTab==='Chat')content=`<section class="chat-panel"><div class="chat-messages">${state.activeChat.length?state.activeChat.map(message=>`<div class="chat-message"><b>${escapeHtml(message.senderName)}</b><p>${escapeHtml(message.body)}</p><time>${formatTimestamp(message.createdAt)}</time></div>`).join(''):`<div class="empty-state"><h3>No Active Chats</h3><p class="muted">No messages yet. Send the first message to your group.</p></div>`}</div><form id="chat-form" class="chat-compose"><input class="in" name="message" maxlength="2000" placeholder="Message ${escapeHtml(group.name)}" aria-label="Message" required><button class="btn primary" type="submit">Send</button></form></section>`
  else if(state.activeGroupTab==='Members')content=`<div class="card"><h3>Members</h3><div class="row" style="margin-top:14px">${avatar(state.account?.name||'You')}<span class="sp">${escapeHtml(state.account?.name||'You')}</span><span class="tag">Owner</span></div></div>`
  else if(state.activeGroupTab==='Settings')content=`<div class="card"><h3>Group settings</h3><p class="muted">Group: ${escapeHtml(group.name)} · ${escapeHtml(group.category)}</p><p class="muted small">Group editing and invitations are not configured yet.</p></div>`
  else {
    const groupPlans=state.plans.filter(plan=>plan.groupId===group.id)
    content=`<div class="grid grid2"><div class="card"><h3>Plans</h3>${groupPlans.length?`<div class="grid" style="margin-top:12px">${groupPlans.map(planRow).join('')}</div>`:`<div class="empty-state"><h3>No Active Plans</h3><p class="muted">No plans have been added to this group.</p><button class="btn primary" data-modal="plan">Create a plan</button></div>`}</div><div class="card"><h3>Group chat</h3><p class="muted">${state.activeChat.length?`${state.activeChat.length} messages`:'No Active Chats'}</p><button class="btn" data-group-tab="Chat">Open chat</button></div></div>`
  }
  return `${head(escapeHtml(group.name),`${escapeHtml(group.category)} · ${group.memberCount} members`,`<button class="btn" data-route="groups">Back to groups</button><button class="btn primary" data-modal="plan">Create plan</button>`)}${tabBar}${content}`
}

async function loadGroupChat(groupId:string) {
  try {
    if(nativeAvailable()&&state.account) {
      state.activeChat=await invoke<ChatMessage[]>('list_group_messages',{accountId:state.account.id,groupId})
    } else {
      state.activeChat=readStored<ChatMessage[]>(`groupgravity-chat-${groupId}`,[])
    }
  } catch(error) {
    state.activeChat=[]
    toast(`Could not load group chat: ${String(error)}`)
  }
}

function preferencesScreen() {
  const p=state.preferences
  return `${head('Your limits','Only you see the exact numbers. The group sees only calculated overlap.')}
  <div class="grid grid2"><div class="card"><div class="row"><h3 class="sp">Private to you</h3><span class="tag">🔒 Hidden</span></div>
    <label class="field">Budget per person: <b>$${p.budgetMin} – $${p.budgetMax}</b></label><input id="budget" type="range" min="0" max="100" value="${p.budgetMax}" style="width:100%;accent-color:var(--ac)">
    <label class="field">Free times</label><div class="row wrap">${['Fri 6p','Fri 8p','Sat 12p','Sat 3p','Sat 6p','Sat 8p'].map(s=>`<button class="chip ${p.availableSlots.includes(s)?'on':''}" data-chip="${s}">${s}</button>`).join('')}</div>
    <label class="field">Furthest you’ll travel</label><select id="travel"><option value="5">5 miles</option><option value="10" ${p.travelLimitMiles===10?'selected':''}>10 miles</option><option value="20" ${p.travelLimitMiles===20?'selected':''}>20 miles</option></select>
    <label class="field">Deal-breakers</label><div class="row wrap">${['loud','crowd','car','late'].map(d=>`<button class="chip ${p.dealBreakers.includes(d)?'on':''}" data-chip="${d}">${d}</button>`).join('')}</div>
    </div><div class="card"><div class="row"><h3 class="sp">Visible to the group</h3><span class="tag">👥 Shared</span></div>
    <label class="field">Activity preferences</label><div class="row wrap">${['Food','Board games','Live music','Walks'].map(v=>`<button class="chip ${p.activityPreferences.includes(v)?'on':''}" data-chip="${v}">${v}</button>`).join('')}</div>
    <label class="field">Willingness to compromise: ${p.willingnessToCompromise}%</label><input id="compromise" type="range" min="0" max="100" value="${p.willingnessToCompromise}" style="width:100%;accent-color:var(--ac)">
    <button class="btn primary" id="save-preferences" style="width:100%;margin-top:22px">Submit preferences</button></div></div>`
}

function discoverScreen() {
  let plans=state.plans.filter(p=>(state.category==='All'||p.category===state.category)&&p.name.toLowerCase().includes(state.query.toLowerCase()))
  const matchingGroups=state.groups.filter(group=>`${group.name} ${group.category}`.toLowerCase().includes(state.query.toLowerCase()))
  plans=[...plans].sort((a,b)=>{
    if(state.sort==='cost') return (a.costPerPerson??999)-(b.costPerPerson??999)
    if(state.sort==='distance') return (a.distanceMiles??999)-(b.distanceMiles??999)
    return (state.results.get(b.id)?.score??0)-(state.results.get(a.id)?.score??0)
  })
  return `${head('Discover plans','Only plans you create are shown.',`<button class="btn" data-route="cmp">Compare (${state.selected.size})</button>`)}
  <div class="row wrap" style="margin-bottom:18px">${['All','Food','Chill','Fun','Outdoors'].map(c=>`<button class="chip ${state.category===c?'on':''}" data-category="${c}">${c}</button>`).join('')}<div class="sp"></div><select id="sort" class="in" style="width:150px"><option value="score">Best match</option><option value="cost" ${state.sort==='cost'?'selected':''}>Lowest cost</option><option value="distance" ${state.sort==='distance'?'selected':''}>Closest</option></select></div>
  ${matchingGroups.length?`<h2 style="margin:18px 0 12px">Groups</h2><div class="grid grid3">${matchingGroups.map(group=>`<button class="card hover" data-group="${group.id}" style="text-align:left"><h3>${escapeHtml(group.name)}</h3><p class="muted small">${escapeHtml(group.category)} · ${group.memberCount} members</p></button>`).join('')}</div>`:''}
  ${plans.length?`<div class="grid grid3" style="margin-top:16px">${plans.map(p=>`<div class="card hover" style="padding:0;overflow:hidden;cursor:pointer" data-plan="${p.id}"><div class="plan-img" style="--a:${p.a};--b:${p.b}">${escapeHtml(p.emoji)}</div><div style="padding:16px"><div class="row"><b class="sp">${escapeHtml(p.name)}</b>${ring(state.results.get(p.id)?.score??null,46)}</div><div class="muted small">${escapeHtml(p.location)} · ${p.distanceMiles??'TBD'} mi · ${p.costPerPerson!=null?'$'+p.costPerPerson:'TBD'}</div><label class="row small muted" style="margin-top:10px" onclick="event.stopPropagation()"><input type="checkbox" data-compare="${p.id}" ${state.selected.has(p.id)?'checked':''}> Compare</label></div></div>`).join('')}</div>`:`<div class="card empty-state"><h2>${state.query?'No matching plans':'No Active Plans'}</h2><p class="muted">${state.query?'Try another search.':state.groups.length?'There are no plans in your groups yet.':'Create a group first, then add a plan.'}</p>${state.query?'':`<button class="btn primary" data-modal="${state.groups.length?'plan':'group'}">${state.groups.length?'Create a plan':'Create a group'}</button>`}</div>`}`
}

function detailScreen() {
  const p=state.plans.find(x=>x.id===state.activePlanId)
  if(!p)return `${head('Plan not found','This plan is no longer available.',`<button class="btn" data-route="disc">Back to plans</button>`)}`
  const r=state.results.get(p.id)
  const status=r?.hasDealBreakerViolation?'blocked':r?.compatible?'compatible':r?.uncheckedChecks?'unchecked':'compromise'
  return `<button class="btn ghost" data-route="disc" style="padding:0;margin-bottom:12px">← Back to plans</button><div class="plan-img" style="--a:${p.a};--b:${p.b};height:230px">${escapeHtml(p.emoji)}</div>
  <div class="row wrap" style="margin:22px 0"><div class="sp"><h1 style="font-size:34px">${escapeHtml(p.name)}</h1><p class="muted">${escapeHtml(p.location)} · ${escapeHtml(p.timeSlot||'Time TBD')} · ${p.costPerPerson!=null?'$'+p.costPerPerson+' each':'Budget TBD'} · ${p.distanceMiles??'TBD'} mi</p></div>${ring(r?.score??null,76)}</div>
  <div class="card" style="margin-bottom:16px"><div class="row wrap"><h3 class="sp">How this plan was checked</h3><span class="tag">Rust constraint engine</span></div><div class="compatibility ${status}" style="margin-top:10px">${r?.summary||'Not checked — submit your private constraints to evaluate this plan.'}</div>${r?.categories.map(c=>`<div class="row" style="padding:8px 0;border-bottom:1px solid var(--line)"><b style="width:120px">${escapeHtml(c.name)}</b><span class="muted small">${escapeHtml(c.explanations.join('; ')||`${c.passed} passed · ${c.failed} failed · ${c.unchecked} unchecked`)}</span></div>`).join('')||''}</div>
  <div class="grid grid2"><div class="card"><h3>Your submitted constraints</h3>${state.preferencesSubmitted?`<p class="muted">Your constraints are evaluated privately. Other members’ requirements are not available in this local build.</p>`:`<p class="muted">No constraints submitted yet.</p><button class="btn" data-route="prefs">Set preferences</button>`}</div><div class="card"><h3>Other plans</h3>${state.plans.filter(x=>x.id!==p.id).slice(0,2).map(planRow).join('<div style="height:8px"></div>')||'<p class="muted">No other plans yet.</p>'}</div></div>`
}

function engineScreen() {
  const groupPlans=state.plans.filter(plan=>!state.activeGroupId||plan.groupId===state.activeGroupId)
  const plan=groupPlans[0]
  const result=plan?state.results.get(plan.id):undefined
  const tabs=['Compatibility','Common ground'].map(t=>`<button class="tab ${state.engineTab===t?'on':''}" data-engine-tab="${t}">${t}</button>`).join('')
  const compatibility=plan?`<div class="card"><h3>${escapeHtml(plan.name)}</h3><p class="muted">${result?.summary||'Submit preferences to evaluate this plan. Results are limited to data currently available on this device.'}</p></div>`:`<div class="card empty-state"><h3>No Active Plans</h3><p class="muted">Create a plan before reviewing compatibility.</p><button class="btn primary" data-modal="${state.groups.length?'plan':'group'}">Get started</button></div>`
  const commonGround=state.preferencesSubmitted?`<div class="card"><h2>Your submitted constraints</h2><p class="muted">Only your own preferences are stored here. Group-wide compatibility requires other members’ submitted data.</p></div>`:`<div class="card empty-state"><h3>No Active Constraints</h3><p class="muted">Submit your private preferences to see what can be evaluated.</p><button class="btn" data-route="prefs">Set preferences</button></div>`
  return `${head('Compatibility engine','Constraints from everyone in your group, combined.')}<div class="tabs">${tabs}</div>${state.engineTab==='Compatibility'?compatibility:commonGround}`
}

function compareScreen() {
  const plans=[...state.selected].map(id=>state.plans.find(p=>p.id===id)).filter((p):p is Plan=>Boolean(p))
  if(plans.length<2) return `${head('Compare plans','Pick two or more plans.')}<div class="card" style="text-align:center;padding:40px"><h3>Nothing to compare yet</h3><button class="btn primary" data-route="disc" style="margin-top:12px">Choose plans</button></div>`
  return `${head('Compare plans','Best value in each row is highlighted.')}<div class="card" style="overflow:auto"><table style="width:100%;border-collapse:collapse"><tr><th></th>${plans.map(p=>`<th>${p.emoji} ${p.name}</th>`).join('')}</tr><tr><td>Compatibility</td>${plans.map(p=>`<td>${state.results.get(p.id)?.score?.toFixed(0)||'—'}%</td>`).join('')}</tr><tr><td>Cost</td>${plans.map(p=>`<td>${p.costPerPerson!=null?'$'+p.costPerPerson:'TBD'}</td>`).join('')}</tr><tr><td>Distance</td>${plans.map(p=>`<td>${p.distanceMiles??'TBD'} mi</td>`).join('')}</tr></table></div>`
}

function mapScreen() {
  const plans=state.plans.filter(plan=>!state.activeGroupId||plan.groupId===state.activeGroupId)
  const selected=plans.find(plan=>plan.id===state.mapPlanId)
  const controls=`<div class="row wrap" style="gap:8px"><button class="chip ${state.mapView==='map'?'on':''}" data-map-view="map">Map</button><button class="chip ${state.mapView==='list'?'on':''}" data-map-view="list">List</button></div>`
  if(!plans.length)return `${head('Map','View plans you have created.')}<div class="card empty-state"><h2>No Active Plans</h2><p class="muted">${state.groups.length?'Create a plan to see it here.':'Create a group first; plans will appear here once added.'}</p><button class="btn primary" data-modal="${state.groups.length?'plan':'group'}">${state.groups.length?'Create a plan':'Create a group'}</button></div>`
  const list=`<div class="grid">${plans.map(plan=>`<button class="card hover row" data-map-plan="${plan.id}"><span class="plan-img" style="--a:${plan.a};--b:${plan.b};width:48px;height:48px">${escapeHtml(plan.emoji)}</span><span class="sp"><b>${escapeHtml(plan.name)}</b><span class="muted small" style="display:block">${plan.distanceMiles===null?'Distance not set':`${plan.distanceMiles} miles`}</span></span></button>`).join('')}</div>`
  const map=`<div class="map-grid" role="region" aria-label="Schematic plan map"><p class="map-disclaimer">No real map data or venue locations are shown. Add verified location data to use map pins.</p>${plans.map((plan,index)=>`<button class="pin ${selected?.id===plan.id?'selected':''}" style="--pin-x:${12+((index*37)%76)}%;--pin-y:${20+((index*53)%65)}%" data-map-plan="${plan.id}" title="${escapeHtml(plan.name)}">${escapeHtml(plan.emoji)}</button>`).join('')}</div>`
  return `${head('Map','A schematic view of plans without verified venue coordinates.',controls)}<div class="map-layout">${state.mapView==='map'?map:list}<aside class="card">${selected?`<h3>${escapeHtml(selected.name)}</h3><p class="muted">${selected.distanceMiles===null?'Distance not set':`${selected.distanceMiles} miles from the group reference point`}</p><p class="muted small">Location is not verified. No live location is shared.</p><button class="btn" data-plan="${selected.id}">Open plan details</button>`:`<h3>Select a plan</h3><p class="muted small">Choose a pin or switch to list view.</p>`}</aside></div>`
}

function notificationsScreen() {
  return `${head('Notifications','Updates for your groups.')}<div class="card empty-state"><h3>No Active Notifications</h3><p class="muted">Group updates will appear here when available.</p></div>`
}

function profileScreen() {
  return `${head('Profile','',`<button class="btn" data-action="edit-profile">Edit profile</button>`)}<div class="grid grid2"><div class="card"><div class="row">${avatar(state.account?.name||'A','var(--ac)',64)}<div><h2>${state.account?.name||'Your name'}</h2><div class="muted small">${state.account?.email||'Email not set'}</div></div></div></div><div class="card"><h3>Planning history</h3><p class="muted">No real decisions recorded.</p></div></div>`
}

function settingsScreen() {
  return `${head('Settings','')}<div class="grid grid2"><div class="card"><h3>Appearance</h3><div class="row" style="padding:12px 0"><span class="sp">Light mode</span><button class="chip ${state.theme==='light'?'on':''}" data-action="theme">Toggle</button></div></div><div class="card"><h3>Your data</h3><button class="btn" data-action="export">Export local data</button><button class="btn" data-action="signout" style="margin-left:8px">Sign out</button><button class="btn danger" data-modal="delete" style="margin-left:8px">Delete account</button></div></div>`
}

function modal() {
  if(!state.modal)return ''
  let content=''
  if(state.modal==='group') content=`<h2>New group</h2><label class="field">Group name</label><input class="in" id="group-name" placeholder="Give your group a name"><label class="field">Category</label><select class="in" id="group-category"><option>Friends</option><option>Family</option><option>Travel</option><option>Work</option></select><div class="row" style="margin-top:22px"><button class="btn ghost" data-action="close-modal">Cancel</button><div class="sp"></div><button class="btn primary" id="create-group">Create group</button></div>`
  if(state.modal==='plan') content=state.groups.length?`<h2>Create a plan</h2><label class="field">Group</label><select class="in" id="plan-group">${state.groups.map(group=>`<option value="${group.id}" ${group.id===state.activeGroupId?'selected':''}>${escapeHtml(group.name)}</option>`).join('')}</select><label class="field">What are you planning?</label><input class="in" id="plan-name" placeholder="Saturday dinner" required><div class="grid grid2"><div><label class="field">Date/time slot</label><select class="in" id="plan-slot"><option value="">Not set</option><option>Fri 6p</option><option>Fri 8p</option><option>Sat 12p</option><option>Sat 6p</option><option>Sat 8p</option></select></div><div><label class="field">Budget each</label><input class="in" id="plan-cost" inputmode="decimal" placeholder="$40"></div></div><label class="field">Distance (miles)</label><input class="in" id="plan-distance" inputmode="decimal" placeholder="5"><label class="field">Venue traits</label><div class="row wrap">${['loud','crowd','quiet','outdoors','late','car'].map(t=>`<button class="chip" data-plan-trait="${t}">${t}</button>`).join('')}</div><div class="row" style="margin-top:22px"><button class="btn ghost" data-action="close-modal">Cancel</button><div class="sp"></div><button class="btn primary" id="create-plan">Create plan</button></div>`:`<h2>Create a group first</h2><p class="muted">Plans belong to a group. Create a group before adding a plan.</p><div class="row" style="margin-top:22px"><button class="btn ghost" data-action="close-modal">Cancel</button><div class="sp"></div><button class="btn primary" data-modal="group">Create group</button></div>`
  if(state.modal==='join') content=`<h2>Join a group</h2><label class="field">Invite code</label><input class="in" id="join-code" placeholder="FRI-8KQ2"><div class="row" style="margin-top:22px"><button class="btn ghost" data-action="close-modal">Cancel</button><div class="sp"></div><button class="btn primary" id="join-group">Join</button></div>`
  if(state.modal==='delete') content=`<h2>Delete your account?</h2><p class="muted">This removes the local account and private preferences in the native app. It cannot be undone.</p><div class="row" style="margin-top:22px"><button class="btn" data-action="close-modal">Keep account</button><div class="sp"></div><button class="btn danger" data-action="delete-account">Delete account</button></div>`
  return `<div class="modal-backdrop" data-action="backdrop"><div class="modal">${content}</div></div>`
}

function view() {
  if(state.route==='landing') return landing()
  if(state.route==='auth') return authScreen()
  const routes:Record<string,()=>string>={dash:dashboard,groups:groupsScreen,group:groupScreen,prefs:preferencesScreen,eng:engineScreen,disc:discoverScreen,detail:detailScreen,cmp:compareScreen,map:mapScreen,notes:notificationsScreen,prof:profileScreen,set:settingsScreen}
  return shell((routes[state.route]||dashboard)())
}

function render() {
  document.documentElement.dataset.theme=state.theme
  document.body.dataset.route=state.route
  $('#app').innerHTML=view()
  document.querySelectorAll('.nav,.bnav button').forEach(node=>{
    const route=(node as HTMLElement).dataset.route
    if(route && route===state.route)node.classList.add('on')
  })
}

async function initializeResults() {
  for(const plan of state.plans) {
    try{await calculate(plan)}catch(error){console.error(`Compatibility calculation failed for ${plan.id}`,error)}
  }
}

export async function startApp() {
  await initializeResults()
  if(state.route==='group'&&state.groups.some(group=>group.id===state.activeGroupId))await loadGroupChat(state.activeGroupId!)
  else if(state.route==='group')state.route='dash'
  if(state.route==='detail'&&!state.activePlanId)state.route='disc'
  render()
  window.addEventListener('hashchange',()=>{state.route=location.hash.slice(1)||'landing';render();window.scrollTo(0,0)})
  document.addEventListener('click',async event=>{
    const target=(event.target as HTMLElement).closest<HTMLElement>('button,a,label,input')
    if(!target)return
    if(target.dataset.route){state.route=target.dataset.route;state.modal=null;if(target.dataset.auth)state.auth=target.dataset.auth;location.hash=state.route;render();return}
    if(target.dataset.action==='theme'){state.theme=state.theme==='dark'?'light':'dark';localStorage.setItem('groupgravity-theme',state.theme);render();return}
    if(target.dataset.modal){state.modal=target.dataset.modal as typeof state.modal;render();return}
    if(target.dataset.action==='close-modal'){state.modal=null;render();return}
    if(target.dataset.action==='back'){history.length>1?history.back():render();return}
    if(target.dataset.action==='backdrop'&&target.classList.contains('modal-backdrop')){state.modal=null;render();return}
    if(target.dataset.action==='signout'){state.account=null;state.route='landing';location.hash='landing';render();toast('Signed out');return}
    if(target.dataset.action==='confirm'){toast('Plan confirmation saved locally');return}
    if(target.dataset.action==='export'){const blob=new Blob([JSON.stringify({preferences:state.preferences,groups:state.groups},null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='groupgravity-local-data.json';a.click();URL.revokeObjectURL(url);toast('Local data export started');return}
    if(target.dataset.action==='delete-account'){state.account=null;state.groups=[];state.plans=[];state.modal=null;localStorage.removeItem('groupgravity-groups');localStorage.removeItem('groupgravity-plans');state.route='landing';location.hash='landing';render();toast('Local app data cleared. Native account deletion requires a configured account service.');return}
    if(target.dataset.plan){state.activePlanId=target.dataset.plan;state.route='detail';location.hash='detail';render();return}
    if(target.dataset.group){state.activeGroupId=target.dataset.group;localStorage.setItem('groupgravity-active-group',target.dataset.group);state.activeGroupTab='Overview';await loadGroupChat(target.dataset.group);state.route='group';location.hash='group';render();return}
    if(target.dataset.groupTab){state.activeGroupTab=target.dataset.groupTab;if(state.activeGroupId&&state.activeGroupTab==='Chat')await loadGroupChat(state.activeGroupId);render();return}
    if(target.dataset.mapView==='map'||target.dataset.mapView==='list'){state.mapView=target.dataset.mapView;render();return}
    if(target.dataset.mapPlan){state.mapPlanId=target.dataset.mapPlan;render();return}
    if(target.dataset.category){state.category=target.dataset.category;render();return}
    if(target.dataset.engineTab){state.engineTab=target.dataset.engineTab;render();return}
    if(target.dataset.authSwitch){state.auth=target.dataset.authSwitch;render();return}
    if(target.dataset.chip!==undefined){target.classList.toggle('on');return}
    if(target.dataset.planTrait){target.classList.toggle('on');return}
    if(target.id==='create-group'){
      const name=(document.querySelector('#group-name') as HTMLInputElement).value.trim()
      const category=(document.querySelector('#group-category') as HTMLSelectElement).value
      if(name.length<2){toast('Enter a group name');return}
      if(nativeAvailable()&&state.account){
        try{const group=await invoke<Group>('create_group',{accountId:state.account.id,name,category});state.groups.push(group)}catch(error){toast(String(error));return}
      }else state.groups.push({id:crypto.randomUUID(),name,category,memberCount:1})
      if(!nativeAvailable())saveGroups()
      state.activeGroupId=state.groups[state.groups.length-1]?.id||null
      if(state.activeGroupId)localStorage.setItem('groupgravity-active-group',state.activeGroupId)
      state.activeGroupTab='Overview'
      state.activeChat=[]
      if(state.activeGroupId)await loadGroupChat(state.activeGroupId)
      state.modal=null
      if(state.activeGroupId){state.route='group';location.hash='group'}
      render();toast('Group created')
      return
    }
    if(target.id==='create-plan'){
      const name=(document.querySelector('#plan-name') as HTMLInputElement).value.trim()
      if(!name){toast('Name your plan');return}
      const costRaw=(document.querySelector('#plan-cost') as HTMLInputElement).value.replace(/[^0-9.]/g,'')
      const distanceRaw=(document.querySelector('#plan-distance') as HTMLInputElement).value
      const traits=[...document.querySelectorAll('[data-plan-trait].on')].map(n=>(n as HTMLElement).dataset.planTrait!)
      const groupId=(document.querySelector('#plan-group') as HTMLSelectElement).value
      if(!state.groups.some(group=>group.id===groupId)){toast('Choose an active group');return}
      const plan:Plan={id:crypto.randomUUID(),groupId,name,location:'Location not provided',costPerPerson:costRaw?Number(costRaw):null,timeSlot:(document.querySelector('#plan-slot') as HTMLSelectElement).value||null,distanceMiles:distanceRaw?Number(distanceRaw):null,traits,category:'Fun',emoji:'✨',a:'#7c5cff',b:'#4d8dff'}
      state.plans.push(plan);savePlans()
      try{await calculate(plan)}catch(error){toast(`Plan saved, but compatibility could not be calculated: ${String(error)}`)}
      state.modal=null;state.route='disc';location.hash='disc';render();toast('Plan created')
      return
    }
    if(target.id==='join-group'){
      const code=(document.querySelector('#join-code') as HTMLInputElement).value.trim()
      if(!code){toast('Enter an invite code');return}
      toast('Invitations are not configured yet. Ask the group owner to add a supported invite service.')
      return
    }
    if(target.id==='save-preferences'){
      const budget=Number((document.querySelector('#budget') as HTMLInputElement)?.value||40)
      const travel=Number((document.querySelector('#travel') as HTMLSelectElement)?.value||10)
      const compromise=Number((document.querySelector('#compromise') as HTMLInputElement)?.value||60)
      const p={...state.preferences,budgetMax:budget,travelLimitMiles:travel,willingnessToCompromise:compromise,
        availableSlots:[...document.querySelectorAll('[data-chip].on')].map(n=>(n as HTMLElement).dataset.chip!).filter(v=>v.includes('p')),
        dealBreakers:[...document.querySelectorAll('[data-chip].on')].map(n=>(n as HTMLElement).dataset.chip!).filter(v=>['loud','crowd','car','late'].includes(v)),
        activityPreferences:[...document.querySelectorAll('[data-chip].on')].map(n=>(n as HTMLElement).dataset.chip!).filter(v=>['Food','Board games','Live music','Walks'].includes(v))}
      state.preferences=p
      state.preferencesSubmitted=true
      savePreferences()
      localStorage.setItem('groupgravity-preferences-submitted','true')
      if(nativeAvailable()&&state.account&&state.groups[0]){
        try{await invoke('save_preferences',{accountId:state.account.id,groupId:state.groups[0].id,preferences:p});toast('Preferences saved securely')}catch(error){toast(String(error));return}
      }else toast('Preferences saved on this device')
      await Promise.all(state.plans.map(calculate))
      render()
      return
    }
  })

  document.addEventListener('input',event=>{
    const target=event.target as HTMLInputElement
    if(target.id!=='global-search')return
    state.query=target.value
    if(!['disc','groups'].includes(state.route)){state.route='disc';location.hash='disc'}
    const cursor=target.selectionStart
    render()
    const search=$('#global-search') as HTMLInputElement
    search.focus()
    if(cursor!==null)search.setSelectionRange(cursor,cursor)
  })

  document.addEventListener('change',async event=>{
    const target=event.target as HTMLInputElement
    if(target.id==='sort'){state.sort=target.value;render()}
    if(target.dataset.compare){target.checked?state.selected.add(target.dataset.compare):state.selected.delete(target.dataset.compare)}
  })

  document.addEventListener('submit',async event=>{
    const formElement=event.target as HTMLFormElement
    if(formElement.id==='chat-form'){
      event.preventDefault()
      const body=String(new FormData(formElement).get('message')||'').trim()
      if(!body||!state.activeGroupId)return
      try{
        if(nativeAvailable()&&state.account){
          const message=await invoke<ChatMessage>('send_group_message',{accountId:state.account.id,groupId:state.activeGroupId,body})
          state.activeChat.push(message)
        }else{
          const message:ChatMessage={id:crypto.randomUUID(),groupId:state.activeGroupId,senderId:state.account?.id||'local-user',senderName:state.account?.name||'You',body,createdAt:new Date().toISOString()}
          state.activeChat.push(message)
          localStorage.setItem(`groupgravity-chat-${state.activeGroupId}`,JSON.stringify(state.activeChat))
        }
        render()
        document.querySelector('.chat-messages')?.scrollTo({top:document.querySelector('.chat-messages')?.scrollHeight||0})
      }catch(error){toast(`Message was not sent: ${String(error)}`)}
      return
    }
    if(formElement.id!=='auth-form')return
    event.preventDefault()
    const form=new FormData(formElement)
    const name=String(form.get('name')||'')
    const email=String(form.get('email')||'')
    const password=String(form.get('password')||'')
    if(state.auth==='forgot'){toast('Password reset requires a configured email service');return}
    try{
      if(nativeAvailable()){
        state.account=state.auth==='signup'?await invoke<Account>('create_account',{input:{name,email,password}}):await invoke<Account>('login',{email,password})
        if(state.account){state.groups=await invoke<Group[]>('list_groups',{accountId:state.account.id})}
      }else{
        if(state.auth==='signup'&&!name.trim())throw new Error('Enter your name')
        state.account={id:'browser-local',name:name.trim()||email.split('@')[0],email}
      }
      state.route='dash';location.hash='dash';render()
      toast(nativeAvailable()?'Account action completed':'Browser preview session started')
    }catch(error){toast(error instanceof Error?error.message:String(error))}
  })
}
