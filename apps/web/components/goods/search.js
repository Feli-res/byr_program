'use client';
import {Suspense,useEffect,useState} from 'react';
import Link from 'next/link';
import {useRouter,useSearchParams} from 'next/navigation';
import {jsonRequest,request} from '../../lib/api';
import {centsToYuan,yuanToCents} from '../../lib/money.mjs';
import {Feedback,useAuth} from '../auth';
import {Failure,Time,Pager} from '../shared/content';
import {useData} from '../../lib/use-data';
import {conditions,useDictionaries} from './common';

const campusNames={shahe:'沙河校区',xitucheng:'西土城校区',other:'其他地点'};
const targetNames={goods:'找商品',post:'搜帖子',mixed:'综合搜索'};
const scopes=[{value:'all',label:'全部'},{value:'goods',label:'商品'},{value:'post',label:'帖子'},{value:'user',label:'用户'}];

function IntentSummary({intent,categoryId,originalText,user}){
  const [openSave,setOpenSave]=useState(false);
  const [name,setName]=useState('');
  const [interval,setInterval]=useState('15');
  const [busy,setBusy]=useState(false);
  const [msg,setMsg]=useState('');
  const [err,setErr]=useState('');

  if(!intent)return null;
  const tags=[targetNames[intent.target]||'智能搜索'];
  if(intent.category)tags.push(`类别：${intent.category}`);
  if(intent.max_price_cents!=null)tags.push(`最高 ¥${centsToYuan(intent.max_price_cents)}`);
  if(intent.campus_code)tags.push(campusNames[intent.campus_code]||intent.campus_code);
  if(intent.brand)tags.push(`品牌：${intent.brand}`);
  if(intent.stylus_support===true)tags.push('支持手写笔');
  if(intent.min_condition)tags.push(`成色：${conditions[intent.min_condition]||intent.min_condition}及以上`);
  if(intent.post_query)tags.push(`帖子语义：${intent.post_query}`);

  const canSaveGoods=user&&intent.target!=='post'&&(categoryId||intent.campus_code||intent.max_price_cents!=null||intent.brand||intent.stylus_support===true||intent.min_condition);

  async function saveReminder(e){
    e.preventDefault();
    setErr('');setMsg('');
    if(!name.trim()){setErr('请填写提醒名称');return;}
    setBusy(true);
    try{
      const conds={};
      if(categoryId)conds.category_id=String(categoryId);
      if(intent.campus_code)conds.campus_code=intent.campus_code;
      if(intent.max_price_cents!=null)conds.max_price_cents=intent.max_price_cents;
      if(intent.brand)conds.brand=intent.brand;
      if(intent.stylus_support===true)conds.stylus_support=true;
      if(intent.min_condition)conds.min_condition=intent.min_condition;
      if(intent.preferences?.length)conds.preferences=intent.preferences;
      await jsonRequest('/api/v1/subscriptions','POST',{name:name.trim(),original_query:originalText.slice(0,1000),conditions:conds,interval_minutes:Number(interval),confirmed:true});
      setMsg('已保存为商品提醒');
      setOpenSave(false);
    }catch(ex){setErr(ex.message);}finally{setBusy(false);}
  }

  return <div className="smart-intent-box">
    <div className="smart-intent-tags">
      <span className="muted">AI 已理解条件：</span>
      {tags.map(t=><span key={t} className="tag">{t}</span>)}
      {canSaveGoods&&!openSave&&<button type="button" className="text-button" onClick={()=>{setName(originalText.slice(0,24));setOpenSave(true);setMsg('');}}>保存为商品提醒</button>}
    </div>
    {intent.preferences?.length>0&&<p className="hint">补充需求：{intent.preferences.join('、')}</p>}
    {msg&&<p className="hint">{msg} · <Link href="/me/subscriptions">查看我的提醒</Link></p>}
    {openSave&&<form className="actions" onSubmit={saveReminder}>
      <input value={name} onChange={e=>setName(e.target.value)} maxLength={40} placeholder="提醒名称" required style={{width:'180px'}}/>
      <select value={interval} onChange={e=>setInterval(e.target.value)} style={{width:'auto'}}>
        <option value="5">每 5 分钟</option><option value="15">每 15 分钟</option><option value="30">每 30 分钟</option><option value="60">每 60 分钟</option>
      </select>
      <button disabled={busy}>{busy?'保存中…':'确认保存'}</button>
      <button type="button" className="text-button" onClick={()=>setOpenSave(false)}>取消</button>
      <Feedback error={err}/>
    </form>}
  </div>;
}

export function Search(){
  const params=useSearchParams(),router=useRouter(),dictionary=useDictionaries(),{user}=useAuth();
  const query=params.toString(),term=params.get('q')||'',urlMode=params.get('mode')||'semantic';
  const isSmartUrl=urlMode==='smart';
  const [searchMode,setSearchMode]=useState(isSmartUrl?'smart':'normal');
  const [normalSubMode,setNormalSubMode]=useState(urlMode==='keyword'?'keyword':'semantic');
  const [q,setQ]=useState(term);
  const [kind,setKind]=useState(params.get('kind')||'all');
  const [showManual,setShowManual]=useState(false);
  const [category,setCategory]=useState(params.get('category_id')||'');
  const [campus,setCampus]=useState(params.get('campus_code')||'');
  const [price,setPrice]=useState(()=>{try{return params.has('max_price_cents')?centsToYuan(Number(params.get('max_price_cents'))):'';}catch{return params.get('max_price_cents')||'';}});
  const [brand,setBrand]=useState(params.get('brand')||'');
  const [stylus,setStylus]=useState(params.get('stylus_support')||'');
  const [condition,setCondition]=useState(params.get('min_condition')||'');
  const [formError,setFormError]=useState('');
  const [smartState,setSmartState]=useState({loading:false,data:null,fallbackNote:''});
  const [history,setHistory]=useState([]);

  function historyKey(uid,mode){return `youzhihui:search_history:${uid}:${mode}`;}

  useEffect(()=>{
    if(!user?.id){setHistory([]);return;}
    try{
      const raw=localStorage.getItem(historyKey(user.id,searchMode));
      const parsed=raw?JSON.parse(raw):[];
      setHistory(Array.isArray(parsed)?parsed:[]);
    }catch{setHistory([]);}
  },[user?.id,searchMode]);

  useEffect(()=>{
    const trimmed=term.trim();
    if(!user?.id||!trimmed)return;
    const mode=isSmartUrl?'smart':'normal';
    try{
      const key=historyKey(user.id,mode);
      const prev=JSON.parse(localStorage.getItem(key)||'[]');
      const next=[trimmed,...(Array.isArray(prev)?prev.filter(x=>x!==trimmed):[])].slice(0,12);
      localStorage.setItem(key,JSON.stringify(next));
      if(searchMode===mode)setHistory(next);
    }catch{}
  },[user?.id,term,isSmartUrl,searchMode]);

  function clearHistory(){
    if(!user?.id)return;
    try{localStorage.removeItem(historyKey(user.id,searchMode));}catch{}
    setHistory([]);
  }

  useEffect(()=>{
    setQ(term);
    setKind(params.get('kind')||'all');
    if(urlMode==='smart'){setSearchMode('smart');}
    else{setSearchMode('normal');setNormalSubMode(urlMode==='keyword'?'keyword':'semantic');}
  },[query]);

  const normalData=useData(
    !isSmartUrl&&term.trim()?`search:${query}`:null,
    ()=>!isSmartUrl&&term.trim()?request('/api/v1/search?'+query):Promise.resolve(null),
  );

  useEffect(()=>{
    if(!isSmartUrl||!term.trim()){setSmartState({loading:false,data:null,fallbackNote:''});return;}
    let cancelled=false;
    async function runSmart(){
      setSmartState({loading:true,data:null,fallbackNote:''});
      const page=Number(params.get('page')||1);
      const reqKind=params.get('kind');
      const payload={text:term.trim(),page};
      if(reqKind&&reqKind!=='all')payload.kind=reqKind;
      try{
        const res=await jsonRequest('/api/v1/ai/smart-search','POST',payload,{timeoutMs:16500});
        if(!cancelled)setSmartState({loading:false,data:res,fallbackNote:''});
      }catch(err){
        const fallback=new URLSearchParams({q:term.trim(),mode:'semantic',page:String(page)});
        if(reqKind)fallback.set('kind',reqKind);
        try{
          const res=await request('/api/v1/search?'+fallback);
          const reason=err.status===401?'登录后可使用 AI 进阶搜索，当前已自动改用普通搜索。':'AI 进阶搜索暂不可用，已自动改用普通搜索。';
          if(!cancelled)setSmartState({loading:false,data:{results:res,intent:null},fallbackNote:reason});
        }catch(e2){
          if(!cancelled)setSmartState({loading:false,data:null,fallbackNote:e2.message||'搜索失败'});
        }
      }
    }
    runSmart();
    return ()=>{cancelled=true;};
  },[isSmartUrl,query,term]);

  function runSearch(textValue){
    setFormError('');
    if(!textValue.trim()){setFormError('请输入搜索内容或需求描述');return;}
    try{
      const next=new URLSearchParams();
      next.set('q',textValue.trim());
      if(searchMode==='smart'){
        next.set('mode','smart');
        if(kind!=='all')next.set('kind',kind);
      }else{
        next.set('mode',normalSubMode);
        next.set('kind',kind);
        if(kind!=='post'&&kind!=='user'){
          if(category)next.set('category_id',category);
          if(campus)next.set('campus_code',campus);
          if(price.trim()!=='')next.set('max_price_cents',String(yuanToCents(price)));
          if(brand.trim())next.set('brand',brand.trim());
          if(stylus)next.set('stylus_support',stylus);
          if(condition)next.set('min_condition',condition);
        }
      }
      router.push('/search?'+next);
    }catch(err){setFormError(err.message);}
  }

  function submit(e){
    e.preventDefault();
    runSearch(q);
  }

  function onPage(page){
    const next=new URLSearchParams(query);
    next.set('page',String(page));
    router.push('/search?'+next);
  }

  const activeResult=isSmartUrl?smartState.data?.results:normalData.value;
  const activeIntent=isSmartUrl?smartState.data?.intent:null;
  const activeCategoryId=isSmartUrl?smartState.data?.category_id:null;
  const back='/search'+(query?'?'+query:'');
  const modeLabel=isSmartUrl?'AI 进阶搜索':urlMode==='keyword'?'普通搜索 · 关键词':'普通搜索';

  return <><section className="panel">
    <div className="panel-heading"><h1>全站搜索</h1><span className="tag">{modeLabel}</span></div>
    <form className="smart-search-form" onSubmit={submit}>
      <div className="smart-mode-tabs">
        <div className="smart-pill-group" role="group" aria-label="搜索模式">
          <button type="button" className="smart-mode-tab" aria-pressed={searchMode==='normal'} onClick={()=>setSearchMode('normal')}>普通搜索</button>
          <button type="button" className="smart-mode-tab" aria-pressed={searchMode==='smart'} onClick={()=>setSearchMode('smart')}>进阶搜索（AI）</button>
        </div>
        <div className="smart-pill-group" role="group" aria-label="内容范围">
          {scopes.map(s=><button key={s.value} type="button" className="smart-scope-tab" aria-pressed={kind===s.value} onClick={()=>setKind(s.value)}>{s.label}</button>)}
        </div>
      </div>
      <textarea
        className="smart-search-input"
        value={q}
        onChange={e=>setQ(e.target.value)}
        onKeyDown={e=>{
          if(e.key!=='Enter'||e.nativeEvent?.isComposing)return;
          if(e.ctrlKey){
            e.preventDefault();
            const el=e.currentTarget,start=el.selectionStart??q.length,end=el.selectionEnd??q.length;
            const nextVal=q.slice(0,start)+'\n'+q.slice(end);
            setQ(nextVal);
            requestAnimationFrame(()=>{el.selectionStart=el.selectionEnd=start+1;});
            return;
          }
          if(!e.shiftKey&&!e.altKey&&!e.metaKey){
            e.preventDefault();
            if(!smartState.loading)runSearch(q);
          }
        }}
        maxLength={searchMode==='smart'?1000:200}
        placeholder={searchMode==='smart'
          ?'用一段话描述你的需求，例如：想收一台2000元以内、沙河校区交易的二手平板，用来记笔记；或：沙河食堂哪家窗口好吃'
          :'输入关键词搜索帖子或商品，例如：图书馆作息 / iPad'}
        required
      />
      <div className="smart-search-actions">
        <button disabled={smartState.loading}>{smartState.loading?'AI 正在分析…':'搜索'}</button>
        {searchMode==='normal'&&<button type="button" className="text-button" onClick={()=>setShowManual(v=>!v)}>{showManual?'收起手动筛选':'展开手动筛选（可选）'}</button>}
        <Link href="/search" onClick={()=>{setQ('');setCategory('');setCampus('');setPrice('');setBrand('');setStylus('');setCondition('');}}>清空</Link>
        <span className="hint">{searchMode==='smart'?(user?'调用 AI 自动提取商品条件并提炼帖子语义。':'提示：登录后可使用 AI 进阶搜索，未登录将自动退回普通搜索。'):'普通搜索不调用外部 AI，响应更快。'}</span>
      </div>
      {user&&history.length>0&&<div className="search-history">
        <div className="search-history-head">
          <span className="muted">{searchMode==='smart'?'进阶搜索历史':'普通搜索历史'}</span>
          <button type="button" className="text-button" onClick={clearHistory}>清空历史记录</button>
        </div>
        <div className="search-history-list">
          {history.map(item=><button key={item} type="button" className="search-history-item" onClick={()=>{setQ(item);runSearch(item);}}>{item}</button>)}
        </div>
      </div>}
      {searchMode==='normal'&&showManual&&<div className="smart-manual-panel"><div className="filter-fields">
        <div><label htmlFor="catalog-normal-mode">匹配方式</label><select id="catalog-normal-mode" value={normalSubMode} onChange={e=>setNormalSubMode(e.target.value)}><option value="semantic">本地语义优先</option><option value="keyword">关键词精确匹配</option></select></div>
        <div><label htmlFor="catalog-category">类别</label><select id="catalog-category" value={category} onChange={e=>setCategory(e.target.value)} disabled={kind==='post'||kind==='user'}><option value="">不限类别</option>{dictionary.value?.categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
        <div><label htmlFor="catalog-campus">交易校区</label><select id="catalog-campus" value={campus} onChange={e=>setCampus(e.target.value)} disabled={kind==='post'||kind==='user'}><option value="">不限校区</option>{dictionary.value?.campuses.map(c=><option key={c.code} value={c.code}>{c.name}</option>)}</select></div>
        <div><label htmlFor="catalog-price">最高价格（元）</label><input id="catalog-price" inputMode="decimal" value={price} onChange={e=>setPrice(e.target.value)} placeholder="不限" disabled={kind==='post'||kind==='user'}/></div>
        <div><label htmlFor="catalog-brand">品牌</label><input id="catalog-brand" value={brand} onChange={e=>setBrand(e.target.value)} maxLength={100} disabled={kind==='post'||kind==='user'}/></div>
        <div><label htmlFor="catalog-stylus">手写笔支持</label><select id="catalog-stylus" value={stylus} onChange={e=>setStylus(e.target.value)} disabled={kind==='post'||kind==='user'}><option value="">不限</option><option value="true">需要支持</option><option value="false">不支持</option></select></div>
        <div><label htmlFor="catalog-condition">最低成色</label><select id="catalog-condition" value={condition} onChange={e=>setCondition(e.target.value)} disabled={kind==='post'||kind==='user'}><option value="">不限</option><option value="new">全新</option><option value="like_new">近新及以上</option><option value="good">良好及以上</option><option value="fair">一般及以上</option></select></div>
      </div></div>}
      <Feedback error={formError}/>
    </form>

    <Failure data={dictionary}/>
    {!term.trim()&&<p className="empty">输入关键词或一段需求描述，开始全站搜索。</p>}
    {isSmartUrl&&smartState.loading&&<p className="muted">正在由 AI 分析描述并检索相关内容…</p>}
    {isSmartUrl&&smartState.fallbackNote&&<p className="message" role="status">{smartState.fallbackNote}</p>}
    {!isSmartUrl&&term.trim()&&<Failure data={normalData}/>}
    {activeIntent&&<IntentSummary intent={activeIntent} categoryId={activeCategoryId} originalText={term.trim()} user={user}/>}
    {activeResult&&<>
      {activeResult.degraded&&<p className="message" role="status">语义检索暂不可用，已改用关键词匹配。</p>}
      <p className="muted">找到 {activeResult.total} 条结果</p>
      <ul className="search-results">{activeResult.items.map(hit=><li key={`${hit.kind}:${hit.id}`}>
        <div className="topic-title"><span className="tag">{hit.kind==='post'?'帖子':hit.kind==='user'?'用户':'商品'}</span>{hit.kind==='user'?<strong>{hit.title}</strong>:<Link href={`/${hit.kind==='post'?'posts':'goods'}/${hit.id}?return_to=${encodeURIComponent(back)}`}>{hit.title}</Link>}</div>
        <p className="topic-excerpt">{hit.excerpt||(hit.kind==='user'?'暂无个人简介':'')}</p>
        <div className="topic-meta"><span>{hit.price_cents!=null&&`${hit.price_cents===0?'免费':'¥ '+centsToYuan(hit.price_cents)} · `}{hit.campus_code&&`${dictionary.value?.campuses.find(c=>c.code===hit.campus_code)?.name||hit.campus_code} · `}{hit.reason}</span><Time value={hit.updated_at}/></div>
      </li>)}</ul>
      {activeResult.items.length===0&&<p className="empty">没有符合条件的结果，可尝试更换表述或放宽条件。</p>}
      <Pager page={activeResult.page} size={activeResult.page_size} total={activeResult.total} onPage={onPage}/>
    </>}
  </section></>;
}

export function SearchPage(){return <Suspense fallback={<p>正在读取搜索条件…</p>}><Search/></Suspense>;}
