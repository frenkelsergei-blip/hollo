/**
 * The ready-made screen of a Space: a plugin with records ("data") whose manifest asks for
 * `"screen": { "template": "tracker", "views": [ … ] }` instead of an HTML file of its own. The AI
 * only describes the views (a number with a goal, a chart, a table with an add form, a checklist);
 * this file turns them into one page that runs in the same sandbox as any plugin screen and
 * reaches its records only through hollo.data. No coding agent, so a Space is made in seconds.
 * Pure (a manifest in, a page out), so it is tested.
 */
import type { DataCollection, PluginData } from './pluginRecords';

export type Agg = 'sum' | 'count' | 'avg' | 'max' | 'min' | 'last';

export type SpaceView =
  | { type: 'stat'; collection: string; field?: string; agg: Agg; goal?: number; period: 'all' | 'week' | 'month'; label: string }
  | { type: 'chart'; collection: string; field?: string; agg: Exclude<Agg, 'last'>; by: 'day' | 'week' | 'month'; label: string }
  | { type: 'table'; collection: string; label: string }
  | { type: 'checklist'; collection: string; label: string; textField: string; doneField: string };

export const SPACE_TEMPLATES = ['tracker'] as const;
export const MAX_VIEWS = 12;
const AGGS = new Set(['sum', 'count', 'avg', 'max', 'min', 'last']);

const str = (v: unknown, max = 40) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : '');

/** The views a template screen shows, checked against the plugin's collections. Left out: a table
 *  for each collection. */
export function parseSpaceViews(raw: unknown, data: PluginData): { views: SpaceView[] } | { error: string } {
  if (raw === undefined || (Array.isArray(raw) && !raw.length)) return { views: data.collections.map((c) => ({ type: 'table' as const, collection: c.name, label: c.label })) };
  if (!Array.isArray(raw)) return { error: 'screen.views must be a list' };
  if (raw.length > MAX_VIEWS) return { error: `screen.views may list at most ${MAX_VIEWS} views` };
  const views: SpaceView[] = [];
  for (const v of raw as Array<Record<string, unknown>>) {
    const type = String(v?.type || '');
    const col: DataCollection | undefined = data.collections.find((c) => c.name === String(v?.collection || (data.collections.length === 1 ? data.collections[0].name : '')));
    if (!col) return { error: `View "${type}": collection "${String(v?.collection || '').slice(0, 30)}" is not one of data.collections` };
    const field = v.field === undefined ? undefined : String(v.field);
    const f = field ? col.fields.find((x) => x.name === field) : undefined;
    if (field && !f) return { error: `View "${type}": "${col.name}" has no field "${field.slice(0, 30)}"` };
    const agg = String(v.agg || (field ? 'sum' : 'count'));
    if (!AGGS.has(agg)) return { error: `View "${type}": agg must be sum, count, avg, max, min or last` };
    if (agg !== 'count' && (!f || (f.type !== 'number' && agg !== 'last'))) return { error: `View "${type}": ${agg} needs a number field` };
    switch (type) {
      case 'stat': {
        const goal = Number(v.goal);
        const period = ['week', 'month'].includes(String(v.period)) ? (String(v.period) as 'week' | 'month') : 'all';
        views.push({ type, collection: col.name, field, agg: agg as Agg, goal: Number.isFinite(goal) && goal > 0 ? goal : undefined, period, label: str(v.label) || (f ? f.label : col.label) });
        break;
      }
      case 'chart': {
        if (agg === 'last') return { error: 'A chart adds up its values: use sum, count, avg, max or min' };
        const by = ['day', 'week', 'month'].includes(String(v.by)) ? (String(v.by) as 'day' | 'week' | 'month') : 'week';
        views.push({ type, collection: col.name, field, agg: agg as Exclude<Agg, 'last'>, by, label: str(v.label) || `${f ? f.label : col.label} by ${by}` });
        break;
      }
      case 'table':
        views.push({ type, collection: col.name, label: str(v.label) || col.label });
        break;
      case 'checklist': {
        const text = col.fields.find((x) => x.type === 'text');
        const done = col.fields.find((x) => x.type === 'bool');
        if (!text || !done) return { error: `A checklist needs a text field and a bool field in "${col.name}"` };
        views.push({ type, collection: col.name, label: str(v.label) || col.label, textField: text.name, doneField: done.name });
        break;
      }
      default:
        return { error: `Unknown view "${type.slice(0, 20)}": use stat, chart, table or checklist` };
    }
  }
  return { views };
}

/** A script-safe JSON literal */
const literal = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

const STYLE = `
.sp-bar{height:10px;border-radius:99px;background:var(--hollo-tint);overflow:hidden;margin-top:10px}
.sp-bar i{display:block;height:100%;background:var(--hollo-accent);border-radius:99px;transition:width .4s}
.sp-goal{font-size:13px;margin-top:6px}
.sp-chart svg{width:100%;height:150px;display:block}
.sp-chart text{font:11px var(--hollo-font);fill:var(--hollo-muted)}
.sp-form{display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end;margin:4px 0 14px}
.sp-form label{display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--hollo-muted);flex:1 1 110px;min-width:0}
.sp-form input,.sp-form select{font:inherit;font-size:14px;color:var(--hollo-ink);background:var(--hollo-bg);border:1px solid var(--hollo-rule);border-radius:10px;padding:8px 10px;min-width:0}
.sp-form label.sp-check{flex:0 0 auto;flex-direction:row;align-items:center;padding-bottom:10px}
.sp-item{display:flex;align-items:center;gap:10px;padding:8px 0;border-top:1px solid var(--hollo-rule)}
.sp-item:first-child{border-top:0}
.sp-item input[type=checkbox]{width:18px;height:18px;accent-color:var(--hollo-accent)}
.sp-item span{flex:1;min-width:0}
.sp-item.sp-done span{text-decoration:line-through;color:var(--hollo-muted)}
.sp-x{background:none;border:0;color:var(--hollo-muted);font:inherit;font-size:13px;cursor:pointer;padding:4px 8px;border-radius:8px}
.sp-x:hover{background:var(--hollo-tint)}
.sp-x.sp-sure{color:var(--hollo-accent);font-weight:600}
.sp-more{margin-top:8px}
.sp-section{margin-top:18px}
.sp-tap{cursor:pointer}
.sp-on{background:var(--hollo-tint);border-radius:10px}
.sp-hint{font-size:12px;margin:0 0 4px}
.sp-editing{padding:10px;border-radius:12px;background:var(--hollo-tint)}
`;

// The page's own script: vanilla JS, data only through hollo.data, text only through textContent
const SCRIPT = `
(function(){
var S=SPEC,store={},root=document.getElementById('space'),showAll={},sure=null,editing={};
var HE=/[\u0590-\u05FF]/.test(S.name+' '+S.collections.map(function(c){return c.label+' '+c.fields.map(function(f){return f.label;}).join(' ');}).join(' '));
var T=HE?{week:' · השבוע',month:' · החודש',of:'% מתוך ',add:'הוספה',save:'שמירה',cancel:'ביטול',sure:'למחוק?',del:'מחיקה',edit:'לחצו על שורה כדי לערוך אותה',empty:function(a){return 'עוד אין כאן כלום. הוסיפו למעלה, או ספרו ל'+a+' בצ׳אט.';},all:function(n){return 'הצג את כל '+n;},none:'הרשימה עוד ריקה.',space:'אפליקציה שלך',broken:'לא הצלחתי לפתוח את הרשומות: '}
 :{week:' · this week',month:' · this month',of:'% of ',add:'Add',save:'Save',cancel:'Cancel',sure:'Delete?',del:'Delete',edit:'Tap an entry to change it',empty:function(a){return 'Nothing here yet. Add the first one above, or tell '+a+' in the chat.';},all:function(n){return 'Show all '+n;},none:'Nothing on the list yet.',space:'Your app',broken:'Couldn’t open the records: '};
if(HE){document.documentElement.dir='rtl';document.documentElement.lang='he';}
function el(t,c,x){var e=document.createElement(t);if(c)e.className=c;if(x!==undefined&&x!==null)e.textContent=String(x);return e;}
function col(n){for(var i=0;i<S.collections.length;i++)if(S.collections[i].name===n)return S.collections[i];return null;}
function fld(c,n){for(var i=0;i<c.fields.length;i++)if(c.fields[i].name===n)return c.fields[i];return null;}
function pad(n){return(n<10?'0':'')+n;}
function iso(d){return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());}
function today(){return iso(new Date());}
function dateField(c){for(var i=0;i<c.fields.length;i++)if(c.fields[i].type==='date')return c.fields[i].name;return null;}
function dayOf(c,r){var f=dateField(c);var v=f&&r[f];return typeof v==='string'&&/^\\d{4}-\\d{2}-\\d{2}$/.test(v)?v:iso(new Date(r.createdAt));}
function num(n){if(typeof n!=='number'||!isFinite(n))return '–';return Math.round(n*100)/100+'';}
function fmt(f,v){if(v===null||v===undefined||v==='')return '';if(f.type==='bool')return v?'✓':'–';if(f.type==='number')return num(v)+(f.unit?' '+f.unit:'');if(f.type==='date'){var d=new Date(v+'T12:00:00');return isNaN(d)?v:d.toLocaleDateString(HE?'he':undefined,{day:'numeric',month:'short'});}return String(v);}
function agg(kind,rows,field){if(kind==='count')return rows.length;var ns=[];for(var i=0;i<rows.length;i++){var v=rows[i][field];if(typeof v==='number')ns.push(v);}
 if(kind==='last'){for(var j=0;j<rows.length;j++){var w=rows[j][field];if(w!==null&&w!==undefined&&w!=='')return w;}return null;}
 if(!ns.length)return kind==='sum'?0:null;var s=0;for(var k=0;k<ns.length;k++)s+=ns[k];
 if(kind==='sum')return s;if(kind==='avg')return s/ns.length;if(kind==='max')return Math.max.apply(null,ns);return Math.min.apply(null,ns);}
function monday(d){var x=new Date(d.getFullYear(),d.getMonth(),d.getDate());var w=(x.getDay()+6)%7;x.setDate(x.getDate()-w);return x;}
function inPeriod(c,rows,p){if(p==='all')return rows;var now=new Date(),from=p==='week'?iso(monday(now)):now.getFullYear()+'-'+pad(now.getMonth()+1)+'-01';return rows.filter(function(r){return dayOf(c,r)>=from;});}
function stat(v){var c=col(v.collection),rows=inPeriod(c,store[v.collection]||[],v.period),f=v.field?fld(c,v.field):null,val=agg(v.agg,rows,v.field);
 var card=el('div','h-card h-stat');var b=el('b',null,v.agg==='count'?val:(f?fmt(f,val):num(val)));card.appendChild(b);
 card.appendChild(el('span',null,v.label+(v.period==='week'?T.week:v.period==='month'?T.month:'')));
 if(v.goal){var pct=Math.max(0,Math.min(100,(Number(val)||0)/v.goal*100));var bar=el('div','sp-bar');var i=el('i');i.style.width=pct+'%';bar.appendChild(i);card.appendChild(bar);
  card.appendChild(el('div','sp-goal h-muted',Math.round(pct)+T.of+num(v.goal)+(f&&f.unit?' '+f.unit:'')));}
 return card;}
function buckets(by){var out=[],now=new Date();
 if(by==='day'){for(var i=13;i>=0;i--){var d=new Date(now.getFullYear(),now.getMonth(),now.getDate()-i);out.push({from:iso(d),to:iso(d),label:d.getDate()+'/'+(d.getMonth()+1)});}}
 else if(by==='week'){var m=monday(now);for(var j=11;j>=0;j--){var s=new Date(m.getFullYear(),m.getMonth(),m.getDate()-7*j),e=new Date(s.getFullYear(),s.getMonth(),s.getDate()+6);out.push({from:iso(s),to:iso(e),label:s.getDate()+'/'+(s.getMonth()+1)});}}
 else{for(var k=11;k>=0;k--){var a=new Date(now.getFullYear(),now.getMonth()-k,1),z=new Date(a.getFullYear(),a.getMonth()+1,0);out.push({from:iso(a),to:iso(z),label:a.toLocaleDateString(HE?'he':undefined,{month:'short'})});}}
 return out;}
function chart(v){var c=col(v.collection),rows=store[v.collection]||[],bs=buckets(v.by),vals=bs.map(function(b){return agg(v.agg,rows.filter(function(r){var d=dayOf(c,r);return d>=b.from&&d<=b.to;}),v.field)||0;});
 var max=Math.max.apply(null,vals.concat([0]))||1,W=600,H=150,pad2=22,bw=W/bs.length,ns='http://www.w3.org/2000/svg';
 var card=el('div','h-card sp-chart');card.appendChild(el('h2',null,v.label));var svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 '+W+' '+H);svg.setAttribute('preserveAspectRatio','none');
 for(var i=0;i<bs.length;i++){var h=(H-pad2-14)*vals[i]/max,r=document.createElementNS(ns,'rect');r.setAttribute('x',String(i*bw+bw*0.18));r.setAttribute('width',String(bw*0.64));r.setAttribute('y',String(H-pad2-h));r.setAttribute('height',String(Math.max(h,vals[i]?2:0)));r.setAttribute('rx','4');r.setAttribute('fill','var(--hollo-accent)');
  var t=document.createElementNS(ns,'title');t.textContent=bs[i].label+': '+num(vals[i]);r.appendChild(t);svg.appendChild(r);
  if(bs.length<=12||i%2===0){var tx=document.createElementNS(ns,'text');tx.setAttribute('x',String(i*bw+bw/2));tx.setAttribute('y',String(H-6));tx.setAttribute('text-anchor','middle');tx.textContent=bs[i].label;svg.appendChild(tx);}
  if(vals[i]){var vt=document.createElementNS(ns,'text');vt.setAttribute('x',String(i*bw+bw/2));vt.setAttribute('y',String(H-pad2-h-4));vt.setAttribute('text-anchor','middle');vt.textContent=num(vals[i]);svg.appendChild(vt);}}
 card.appendChild(svg);return card;}
function input(f){var w=el('label',f.type==='bool'?'sp-check':null),i;
 if(f.type==='choice'){i=el('select');i.appendChild(el('option',null,''));for(var k=0;k<f.options.length;k++){var o=el('option',null,f.options[k]);o.value=f.options[k];i.appendChild(o);}}
 else{i=el('input');i.type=f.type==='number'?'number':f.type==='date'?'date':f.type==='bool'?'checkbox':'text';if(f.type==='number')i.step='any';if(f.type==='text')i.dir='auto';}
 if(f.type==='date')i.value=f.default==='today'||!f.default?today():String(f.default);else if(f.default!==undefined&&f.type!=='bool')i.value=String(f.default);else if(f.type==='bool')i.checked=f.default===true;
 i.name=f.name;if(f.type==='bool'){w.appendChild(i);w.appendChild(document.createTextNode(' '+f.label));}else{w.appendChild(document.createTextNode(f.label+(f.unit&&f.unit.toLowerCase()!==String(f.label).toLowerCase()?' ('+f.unit+')':'')));w.appendChild(i);}return w;}
function form(c,only,rec){var fm=el('div','sp-form'+(rec?' sp-editing':'')),fs=only?[fld(c,only)]:c.fields;for(var i=0;i<fs.length;i++){var w=input(fs[i]);if(rec){var x=w.querySelector('[name]'),v=rec[fs[i].name];if(fs[i].type==='bool')x.checked=!!v;else x.value=v===null||v===undefined?'':String(v);}fm.appendChild(w);}
 var b=el('button','h-button',rec?T.save:T.add);b.type='button';fm.appendChild(b);
 if(rec){var cn=el('button','h-button h-button--ghost',T.cancel);cn.type='button';cn.onclick=function(){delete editing[c.name];render();};fm.appendChild(cn);}
 // The sandbox has no allow-forms, so there is no submit: the button and Enter add the entry
 fm.onkeydown=function(e){if(e.key==='Enter'&&e.target.tagName==='INPUT'){e.preventDefault();b.onclick();}};
 b.onclick=function(){var vals={};for(var i=0;i<fs.length;i++){var f=fs[i],x=fm.querySelector('[name="'+f.name+'"]');if(!x)continue;if(f.type==='bool')vals[f.name]=x.checked;else if(x.value!=='')vals[f.name]=x.value;}
  if(rec)for(var j=0;j<fs.length;j++){if(fs[j].type!=='bool'&&!(fs[j].name in vals))vals[fs[j].name]=null;}
  b.disabled=true;(rec?hollo.data.update(c.name,rec.id,vals):hollo.data.add(c.name,vals)).then(function(){if(rec)delete editing[c.name];load();}).catch(function(err){note(fm,err.message);}).then(function(){b.disabled=false;});};
 return fm;}
function note(at,msg){var n=el('p','h-note',msg);at.parentNode.insertBefore(n,at.nextSibling);setTimeout(function(){n.remove();},5000);}
function del(c,r){var x=el('button','sp-x','✕');x.title=T.del;x.onclick=function(){if(sure!==r.id){sure=r.id;x.textContent=T.sure;x.className='sp-x sp-sure';setTimeout(function(){if(sure===r.id){sure=null;x.textContent='✕';x.className='sp-x';}},3000);return;}
 sure=null;hollo.data.remove(c.name,r.id).then(load).catch(function(e){note(x.parentNode,e.message);});};return x;}
function table(v){var c=col(v.collection),rows=store[v.collection]||[],card=el('div','h-card'),ed=null;for(var q=0;q<rows.length;q++)if(rows[q].id===editing[c.name])ed=rows[q];card.appendChild(el('h2',null,v.label));card.appendChild(form(c,null,ed));
 if(!rows.length){card.appendChild(el('p','h-empty',T.empty(S.assistant)));return card;}
 card.appendChild(el('p','sp-hint h-muted',T.edit));
 var lim=showAll[v.collection]?rows.length:20;
 for(var i=0;i<Math.min(rows.length,lim);i++){var r=rows[i],row=el('div','h-row'),main=el('div','h-row__main'),first=null,rest=[];
  for(var k=0;k<c.fields.length;k++){var f=c.fields[k],t=fmt(f,r[f.name]);if(!t)continue;if(!first&&f.type!=='bool'){first=t;continue;}rest.push(f.type==='bool'?(r[f.name]?f.label:''):(f.type==='text'||f.type==='choice'||(f.type==='number'&&f.unit)?t:f.label+' '+t));}
  main.className='h-row__main sp-tap';main.title=T.edit;(function(rid){main.onclick=function(){editing[c.name]=rid;render();var f=root.querySelector('.sp-editing');if(f&&f.scrollIntoView)f.scrollIntoView({block:'center',behavior:'smooth'});};})(r.id);if(r.id===editing[c.name])row.className='h-row sp-on';var bb=el('b',null,first||'–');bb.dir='auto';main.appendChild(bb);var sp=el('span',null,rest.filter(Boolean).join(' · '));sp.dir='auto';main.appendChild(sp);row.appendChild(main);var end=el('div','h-row__end');end.appendChild(del(c,r));row.appendChild(end);card.appendChild(row);}
 if(rows.length>lim){var m=el('button','h-button h-button--ghost sp-more',T.all(rows.length));m.onclick=function(){showAll[v.collection]=true;render();};card.appendChild(m);}
 return card;}
function checklist(v){var c=col(v.collection),rows=(store[v.collection]||[]).slice().sort(function(a,b){return (a[v.doneField]?1:0)-(b[v.doneField]?1:0)||a.createdAt-b.createdAt;}),card=el('div','h-card');card.appendChild(el('h2',null,v.label));
 for(var i=0;i<rows.length;i++){(function(r){var it=el('div','sp-item'+(r[v.doneField]?' sp-done':'')),cb=el('input');cb.type='checkbox';cb.checked=!!r[v.doneField];
  cb.onchange=function(){var p={};p[v.doneField]=cb.checked;hollo.data.update(c.name,r.id,p).then(load).catch(function(e){cb.checked=!cb.checked;note(it,e.message);});};
  it.appendChild(cb);var s=el('span',null,r[v.textField]||'');s.dir='auto';it.appendChild(s);it.appendChild(del(c,r));card.appendChild(it);})(rows[i]);}
 if(!rows.length)card.appendChild(el('p','h-empty',T.none));
 card.appendChild(form(c,v.textField));return card;}
function render(){root.textContent='';var page=el('div','h-page');page.appendChild(el('div','h-eyebrow',T.space));var h=el('h1','h-title',S.name);h.dir='auto';page.appendChild(h);if(S.description){var l=el('p','h-lede',S.description);l.dir='auto';page.appendChild(l);}
 var stats=S.views.filter(function(v){return v.type==='stat';});if(stats.length){var g=el('div','h-grid');stats.forEach(function(v){g.appendChild(stat(v));});page.appendChild(g);}
 S.views.forEach(function(v){if(v.type==='stat')return;var s=el('div','sp-section');s.appendChild(v.type==='chart'?chart(v):v.type==='table'?table(v):checklist(v));page.appendChild(s);});root.appendChild(page);}
function load(){var names={};S.views.forEach(function(v){names[v.collection]=1;});
 return Promise.all(Object.keys(names).map(function(n){return hollo.data.list(n).then(function(r){store[n]=(r&&r.entries)||[];});})).then(render).catch(function(e){root.textContent='';root.appendChild(el('p','h-empty',T.broken+e.message));});}
hollo.onChange(load);load();
})();`;

/** The page of a template screen. `assistant` is the assistant's name, for the empty-state line. */
export function spaceScreenHtml(plugin: { name: string; description?: string; data: PluginData; views: SpaceView[] }, assistant = 'Hollo'): string {
  const spec = { name: plugin.name, description: plugin.description || '', collections: plugin.data.collections, views: plugin.views, assistant };
  return `<style>${STYLE}</style><div id="space"><p class="h-empty">Opening…</p></div><script>var SPEC=${literal(spec)};${SCRIPT}</script>`;
}
