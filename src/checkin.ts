/**
 * The check-in at the top of the Mind page.
 *
 * A plan is set once, on a calm day: size, losses before stopping, and how many days in a row on plan it takes
 * before size may go up. Then two short check-ins a trading day, before the first trade and after the last one.
 * It speaks up on the days plans tend to slip: after two or more green days, and after a red one. Size may go
 * down, and back up to its max, at any time. The max itself holds until the count is reached; that lifts it one
 * step and starts a new count. The Futures page keeps to the same max.
 * A day counts by whether the plan was kept, never by profit.
 *
 * Kept in localStorage, in this browser only:
 *   mind.plan  {size, mes, max, maxMes, loss, goal, note, since, first}    size and max: MNQ contracts, mes and maxMes: MES contracts; since: the first date that counts toward the goal
 *   mind.days  {"2026-12-29": {pre:{t,pull}, post:{t,size,target,loss,res}}}    res: g green, r red, n no trades
 * The small dot on the Mind tab (src/sitenav.ts) reads the same two.
 */
export const CHECKIN_HTML = `<section class="card ci" id="checkin" aria-label="Daily check-in"></section>`;

export const CHECKIN_CSS = `
.ci h2{margin-bottom:6px}
.ci .goal{margin:0;color:var(--text);font-size:15px}.ci .goal b{color:var(--hi)}
.ci .prog{margin:14px 0 0}
.ci .prog p{display:flex;justify-content:space-between;margin:0 0 6px;font-size:13px;color:var(--dim)}.ci .prog p b{color:var(--hi)}
.ci .bar{height:8px;border-radius:4px;background:var(--bg);overflow:hidden}.ci .bar i{display:block;height:100%;border-radius:4px;background:var(--up)}
.ci .heads{margin:14px 0 0;padding:12px 14px;border-radius:6px;background:rgba(255,152,0,.12);border:1px solid rgba(255,152,0,.45);color:#ffcc80;font-size:15px}
.ci .heads b{display:block;color:var(--hi)}
.ci .ans{margin:10px 0 0;padding:12px 14px;border-radius:6px;background:rgba(41,98,255,.12);border:1px solid rgba(41,98,255,.4);color:#c5d4ff;font-size:15px}
.ci .ans b{color:var(--hi)}.ci .ans.good{background:rgba(34,171,148,.12);border-color:rgba(34,171,148,.45);color:#a5e6d8}
.ci .mine{margin:10px 0 0;padding:8px 12px;border-left:3px solid var(--accent);background:var(--bg);color:var(--hi);border-radius:0 6px 6px 0;font-size:15px;overflow-wrap:anywhere}
.ci .q{margin:16px 0 8px;font-size:14px;color:var(--dim)}
.ci .tick{display:flex;align-items:center;gap:12px;width:100%;margin-top:8px;padding:10px 12px;text-align:left;background:var(--bg);border:1px solid var(--line2);color:var(--text);font-weight:500}
.ci .tick i{flex:none;width:24px;height:24px;border-radius:50%;border:2px solid var(--line2);display:grid;place-content:center;font:700 14px/1 var(--sans);color:transparent}
.ci .tick[aria-pressed=true]{border-color:rgba(34,171,148,.6);color:var(--hi)}.ci .tick[aria-pressed=true] i{background:var(--up);border-color:var(--up);color:#fff}
.ci .kr{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:8px}.ci .kr>span{font-size:15px}
.ci .kr .seg{flex:0 0 172px}
.ci .seg button[data-c=g][aria-pressed=true]{background:rgba(34,171,148,.28);color:#4fd1b8}.ci .seg button[data-c=r][aria-pressed=true]{background:rgba(247,82,95,.26);color:#ff8a93}
.ci .chips button[aria-pressed=true]{background:var(--accent);border-color:var(--accent);color:#fff}
.ci .foot{display:flex;gap:18px;flex-wrap:wrap;margin-top:8px}
.ci .ghost.wide{margin-top:12px}
#hLog+.hint{margin-bottom:14px}
`;

export const CHECKIN_JS = String.raw`
(function(){
const box=document.getElementById('checkin');if(!box)return;
const get=(k,d)=>{try{const v=JSON.parse(localStorage.getItem(k));return v==null?d:v}catch{return d}},set=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch{}};
const esc=x=>String(x==null?'':x).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const NY=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'});
const today=()=>NY.format(Date.now()),dow=d=>new Date(d+'T12:00:00Z').getUTCDay(),shut=d=>dow(d)===0||dow(d)===6;
const dayName=d=>['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][dow(d)];
const amt=(a,b)=>a+' MNQ or '+b+' MES',cts=P=>amt(P.size,P.mes),maxs=P=>amt(P.max,P.maxMes),los=n=>n+(n===1?' loss':' losses'),dys=n=>n+(n===1?' day':' days');
const kept=p=>p.size&&p.target&&p.loss;
/** The saved plan. One from before sizes had a max gets the starting one. */
const plan=()=>{const P=get('mind.plan',null);return P&&!P.max?{...P,size:Math.min(2,P.size),mes:Math.min(4,P.size*2),max:2,maxMes:4}:P};
/** One step up: one more MNQ, two more MES. A size already at the max moves up with it. */
const up1=P=>({max:P.max+1,maxMes:P.maxMes+2,size:P.size===P.max?P.max+1:P.size,mes:P.mes===P.maxMes?P.maxMes+2:P.mes});
/** Finished trading days, newest first. Days without a trade neither count nor break anything. */
const done=()=>Object.entries(get('mind.days',{})).filter(([,x])=>x.post&&x.post.res!=='n').sort((a,b)=>a[0]<b[0]?1:-1);
function streak(P){let n=0;for(const [d,x] of done()){if(d<P.since||!kept(x.post))break;n++}return n}
function greens(){let n=0;for(const [,x] of done()){if(x.post.res!=='g')break;n++}return n}
/** The latest earlier day that was started and never finished, up to five days back. */
function unfinished(){const D=get('mind.days',{}),t=today(),from=NY.format(Date.now()-5*864e5);return Object.keys(D).filter(d=>d<t&&d>=from&&D[d].pre&&!D[d].post).sort().pop()||''}

let edit=null,ticks={},ans={},pull='',bigger=false,redo=false,msg='';
const reset=()=>{edit=null;ticks={};ans={};pull='';bigger=false;redo=false;msg=''};
const seg=(k,v,o)=>'<div class="seg" data-seg="'+k+'">'+o.map(([x,t,c])=>'<button type="button" data-v="'+x+'"'+(c?' data-c="'+c+'"':'')+' aria-pressed="'+(String(v)===String(x))+'">'+t+'</button>').join('')+'</div>';
const btn=(a,t,c)=>'<button type="button" class="'+c+'" data-a="'+a+'">'+t+'</button>';
const goalLine=P=>'<p class="goal"><b>Base hits.</b> '+cts(P)+', first target, done after '+los(P.loss)+'.</p>';
const mine=P=>P.note?'<p class="mine">\u201c'+esc(P.note)+'\u201d</p>':'';
function progress(P){const n=streak(P);return '<div class="prog"><p><span><b>'+n+' of '+P.goal+'</b> days in a row on plan</span><span>'+(n>=P.goal?'Size unlocked':'Max '+maxs(P))+'</span></p><div class="bar"><i style="width:'+Math.min(100,n/P.goal*100)+'%"></i></div></div>'}

const upTo=n=>Array.from({length:n},(_,i)=>[i+1,i+1]);
function setup(){
  const P=plan(),e=edit,locked=!!P&&!free(P);
  return '<h2>'+(P?'Change my plan':'Set your plan while you\u2019re calm')+'</h2><p class="hint top0">'+(locked?'Go smaller any time, and back up to '+maxs(P)+'. Going above that opens up after '+dys(P.goal)+' in a row on plan.':'You set this once. Then it checks in with you every trading day and holds you to it.')+'</p>'+
    '<p class="q">MNQ contracts per trade</p>'+seg('size',e.size,upTo(e.max))+
    '<p class="q">MES contracts per trade</p>'+seg('mes',e.mes,upTo(e.maxMes))+
    '<p class="q">Done for the day after</p>'+seg('loss',e.loss,[1,2,3].map(x=>[x,los(x)]))+
    '<p class="q">My max can go up after this many days in a row on plan</p>'+seg('goal',e.goal,[10,15,20].map(x=>[x,x]))+
    '<label class="field">When I feel like going bigger, remind me (optional)<input type="text" id="ciNote" maxlength="200" autocomplete="off" placeholder="in your own words" value="'+esc(e.note)+'"></label>'+
    (msg?'<p class="msg">'+msg+'</p>':'')+btn('save','This is my plan','primary')+(P?'<div class="foot">'+btn('cancel','Cancel','link')+'</div>':'');
}
/** Free to change either way: the count is reached, or it's the very first plan and no trading day has used it yet. */
const free=P=>streak(P)>=P.goal||!!P.first&&!Object.keys(get('mind.days',{})).some(d=>d>=P.since);
function before(P){
  const g=greens(),last=done()[0],red=last&&last[1].post.res==='r',watch=g>=2||red;
  let h='<h2>Before you trade today</h2>'+goalLine(P)+progress(P);
  if(g>=2)h+='<p class="heads"><b>'+g+' green days in a row.</b>This is when size creeps up and targets get stretched. The run came from the plan, so today is the same as yesterday.</p>';
  else if(red)h+='<p class="heads"><b>Last time was red.</b>Today doesn\u2019t have to make it back. One normal day, same plan.</p>';
  if(watch){
    h+='<p class="q">What\u2019s pulling at you today?</p><div class="chips" data-pull>'+[['none','Nothing'],['big','Go bigger'],['hold','Hold past the target'],['back','Make money back']].map(([k,t])=>'<button type="button" data-v="'+k+'" aria-pressed="'+(pull===k)+'">'+t+'</button>').join('')+'</div>';
    if(pull)h+='<p class="ans'+(pull==='none'?' good':'')+'">'+({none:'Good. Same plan as every other day.',big:streak(P)>=P.goal?'You\u2019ve reached your number, so you can move up one step. Do it here before you trade, not in the middle of one.':'Not yet. That\u2019s '+streak(P)+' of '+P.goal+' days. Today is <b>'+cts(P)+'</b>.',hold:'Take the <b>first target</b>. If it keeps running, wait for the next setup and get back in.',back:'Trying to win it back is how one red day turns into two. <b>'+cts(P)+', done after '+los(P.loss)+'.</b>'}[pull])+'</p>'+(pull==='none'?'':mine(P));
  }
  h+='<p class="q">Tap each one to agree</p>'+[['size','My size is '+cts(P)+', on every trade'],['target','I\u2019m out at the first target'],['loss','I\u2019m done after '+los(P.loss)]].map(([k,t])=>'<button type="button" class="tick" data-tick="'+k+'" aria-pressed="'+!!ticks[k]+'"><i>\u2713</i>'+t+'</button>').join('');
  return h+(msg?'<p class="msg">'+msg+'</p>':'')+btn('in','I\u2019m sticking to it','primary');
}
function during(P){
  const n=streak(P);
  return '<h2>You\u2019re checked in</h2>'+goalLine(P)+progress(P)+
    (bigger?'<p class="ans'+(n>=P.goal?' good':'')+'">'+(n>=P.goal?'<b>You earned it.</b> '+dys(n)+' in a row on plan. Finish today at '+cts(P)+', then move up when you check out.':'<b>Not today.</b> You said '+dys(P.goal)+' in a row first, and you\u2019re at '+n+'. The you who set that was calm. Stay at '+cts(P)+' and take the first target.')+'</p>'+(n>=P.goal?'':mine(P)):'')+
    btn('close','I\u2019m done trading today','primary')+(bigger?'':btn('bigger','I feel like going bigger','ghost wide'));
}
function closing(P,d){
  const past=d!==today(),row=(k,t)=>'<div class="kr"><span>'+t+'</span>'+seg(k,ans[k],[['1','Yes','g'],['0','No','r']])+'</div>';
  return '<h2>'+(past?'How did '+dayName(d)+' go?':'How did today go?')+'</h2><p class="hint top0">Be honest, it\u2019s only for you. A red day on plan counts as a good day.</p>'+
    '<p class="q">The day was</p>'+seg('res',ans.res,[['g','Green','g'],['r','Red','r'],['n','No trades']])+
    (ans.res==='n'||!ans.res?'':'<p class="q">Did you stick to it?</p>'+row('size','Kept my size')+row('target','Out at the first target, or stopped out')+row('loss','Never went past '+los(P.loss)))+
    (msg?'<p class="msg">'+msg+'</p>':'')+btn('finish','Save','primary')+(past?'':'<div class="foot">'+btn('back','Not done yet','link')+'</div>');
}
function after(P,x){
  const p=x.post,n=streak(P),none=p.res==='n',ok=kept(p),miss=[p.size?'':'changed size',p.target?'':'didn\u2019t take the first target',p.loss?'':'went past '+los(P.loss)].filter(Boolean).join(' and ');
  return '<h2>Done for today</h2>'+goalLine(P)+progress(P)+
    '<p class="ans'+(ok||none?' good':'')+'">'+(none?'No trades. Sitting out is part of the plan, and your count stays where it is.':ok?(p.res==='r'?'<b>Red, but on plan.</b> That\u2019s a good day. The count goes up.':'<b>Green and on plan.</b> Tomorrow is exactly the same.'):'<b>Off plan today:</b> '+miss+'. The count starts over, and tomorrow is a normal day: '+cts(P)+', first target.')+'</p>'+
    (n>=P.goal?'<p class="ans good"><b>'+dys(n)+' in a row on plan.</b> You earned one step up. The count starts again after that, and staying where you are is fine too.</p>'+btn('raise','Raise my max to '+maxs(up1(P)),'primary'):'')+
    '<div class="foot">'+btn('redo','Fix today\u2019s answers','link')+btn('edit','Change my plan','link')+'</div>';
}
function draw(){
  const P=plan(),d=today(),x=get('mind.days',{})[d]||{},u=P?unfinished():'';
  if(!P&&!edit)edit={size:2,mes:4,max:2,maxMes:4,loss:2,goal:10,note:''};
  box.dataset.day=d;
  box.innerHTML=edit?setup():u?closing(P,u):redo?closing(P,d):x.post?after(P,x):x.pre?during(P):shut(d)?
    '<h2>Markets are closed today</h2>'+goalLine(P)+progress(P)+'<p class="hint">Nothing to do. Next check-in is before you trade Monday.</p><div class="foot">'+btn('edit','Change my plan','link')+'</div>':
    before(P)+'<div class="foot">'+btn('edit','Change my plan','link')+'</div>';
  if(window.__navDue)window.__navDue();
}
function save(){
  const P=plan(),e=edit;e.note=document.getElementById('ciNote').value.trim();
  if(P&&!free(P)&&(e.loss>P.loss||e.goal<P.goal)){
    msg='That loosens the plan. You\u2019re at '+streak(P)+' of '+dys(P.goal)+'. It opens up when you get there.';draw();return}
  const up=P&&(e.loss>P.loss||e.goal<P.goal);
  set('mind.plan',{size:e.size,mes:e.mes,max:e.max,maxMes:e.maxMes,loss:e.loss,goal:e.goal,note:e.note,since:P&&!up?P.since:next(),first:!P||!!P.first&&free(P)});reset();draw();
}
/** A new count starts today, or tomorrow if today is already finished. */
function next(){const d=today(),x=get('mind.days',{})[d];return x&&x.post?NY.format(Date.now()+864e5):d}
function put(d,k,v){const D=get('mind.days',{});D[d]={...D[d],[k]:v};set('mind.days',D)}
box.addEventListener('click',ev=>{
  const b=ev.target.closest('button');if(!b)return;
  if(box.dataset.day!==today()){reset();draw();return}                     // left open overnight: show the new day first
  const P=plan(),s=b.closest('[data-seg]'),note=document.getElementById('ciNote');if(note&&edit)edit.note=note.value;
  msg='';
  if(s){const k=s.dataset.seg,v=b.dataset.v;if(edit)edit[k]=+v;else ans[k]=v;draw();return}
  if(b.closest('[data-pull]')){pull=b.dataset.v;draw();return}
  if(b.dataset.tick){ticks[b.dataset.tick]=!ticks[b.dataset.tick];draw();return}
  const a=b.dataset.a,d=unfinished()||today();
  if(a==='save'){save();return}
  if(a==='cancel')reset();
  if(a==='edit'){reset();edit={size:P.size,mes:P.mes,max:P.max,maxMes:P.maxMes,loss:P.loss,goal:P.goal,note:P.note||''}}
  if(a==='in'){
    const w=greens()>=2||(done()[0]&&done()[0][1].post.res==='r');
    if(w&&!pull)msg='Tap what\u2019s pulling at you first. \u201cNothing\u201d is fine too.';
    else if(!(ticks.size&&ticks.target&&ticks.loss))msg='Tap all three to agree first.';
    else{put(d,'pre',{t:Date.now(),pull});reset()}
  }
  if(a==='bigger')bigger=true;
  if(a==='close'||a==='redo'){const p=(get('mind.days',{})[d]||{}).post;reset();redo=true;if(p)ans={res:p.res,...(p.res==='n'?{}:{size:p.size?'1':'0',target:p.target?'1':'0',loss:p.loss?'1':'0'})}}
  if(a==='back')reset();
  if(a==='finish'){
    if(!ans.res)msg='Was the day green, red or no trades?';
    else if(ans.res!=='n'&&!(ans.size&&ans.target&&ans.loss))msg='Answer all three first.';
    else{const y=k=>ans.res==='n'||ans[k]==='1';put(d,'post',{t:Date.now(),res:ans.res,size:y('size'),target:y('target'),loss:y('loss')});reset()}
  }
  if(a==='raise'&&streak(P)>=P.goal){set('mind.plan',{...P,...up1(P),since:next(),first:false});reset()}
  draw();
});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&box.dataset.day!==today()){reset();draw()}});
draw();
})();
`;
