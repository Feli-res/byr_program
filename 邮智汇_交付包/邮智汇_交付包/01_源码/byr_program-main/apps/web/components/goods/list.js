'use client';
import {Suspense,useEffect,useState} from 'react';
import Link from 'next/link';
import {useRouter,useSearchParams,usePathname} from 'next/navigation';
import {jsonRequest,request} from '../../lib/api';
import {centsToYuan,yuanToCents} from '../../lib/money.mjs';
import {Feedback,Protected,useAuth} from '../auth';
import {Failure,Time,Pager} from '../shared/content';
import {useData} from '../../lib/use-data';
import {states,conditions,useDictionaries,GoodsMenu,Filters} from './common';

function GoodsAside({dictionaries}){
  const {user}=useAuth(),router=useRouter();
  const draftKey=`youzhihui:goods_draft:${user?.id||'guest'}`;
  const [text,setText]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [confirmOpen,setConfirmOpen]=useState(false);
  const [saveName,setSaveName]=useState('');
  const [saveInterval,setSaveInterval]=useState('15');
  const [category,setCategory]=useState('');
  const [campus,setCampus]=useState('');
  const [price,setPrice]=useState('');
  const [brand,setBrand]=useState('');
  const [stylus,setStylus]=useState('');
  const [condition,setCondition]=useState('');
  const [preferences,setPreferences]=useState([]);

  useEffect(()=>{
    try{setText(sessionStorage.getItem(draftKey)||'');}catch{}
  },[draftKey]);

  function updateDraft(val){
    setText(val);
    setError('');
    setNotice('');
    try{
      if(val)sessionStorage.setItem(draftKey,val);
      else sessionStorage.removeItem(draftKey);
    }catch{}
  }

  function goSearch(){
    const q=text.trim();
    const next=new URLSearchParams({mode:'smart',kind:'goods'});
    if(q)next.set('q',q);
    router.push('/search?'+next);
  }

  async function prepareReminder(){
    setError('');setNotice('');
    if(!text.trim()){setError('请先填写你的找货需求');return;}
    setBusy(true);
    try{
      const {intent}=await jsonRequest('/api/v1/ai/goods-intent','POST',{text:text.trim()},{timeoutMs:16500});
      const cat=dictionaries?.categories.find(c=>c.name===intent.category);
      setCategory(cat?String(cat.id):'');
      setCampus(intent.campus_code||'');
      setPrice(intent.max_price_cents!=null?centsToYuan(intent.max_price_cents):'');
      setBrand(intent.brand||'');
      setStylus(intent.stylus_support===true?'true':'');
      setCondition(intent.min_condition||'');
      setPreferences(intent.preferences||[]);
      setSaveName(text.trim().slice(0,24));
      setConfirmOpen(true);
    }catch(ex){
      setError(ex.message||'暂无法解析，请前往商品提醒页手动设置');
    }finally{setBusy(false);}
  }

  async function saveReminder(e){
    e.preventDefault();
    setError('');setNotice('');
    if(!saveName.trim()){setError('请填写提醒名称');return;}
    setBusy(true);
    try{
      const conds={};
      if(category)conds.category_id=category;
      if(campus)conds.campus_code=campus;
      if(price.trim()!=='')conds.max_price_cents=yuanToCents(price);
      if(brand.trim())conds.brand=brand.trim();
      if(stylus)conds.stylus_support=stylus==='true';
      if(condition)conds.min_condition=condition;
      if(preferences.length)conds.preferences=preferences;
      await jsonRequest('/api/v1/subscriptions','POST',{name:saveName.trim(),original_query:text.trim().slice(0,1000),conditions:conds,interval_minutes:Number(saveInterval),confirmed:true});
      setConfirmOpen(false);
      setNotice('已保存为商品提醒');
    }catch(ex){setError(ex.message);}finally{setBusy(false);}
  }

  return <aside className="forum-aside" aria-label="商品助手">
    <section className="panel forum-aside-card">
      <h2>需求草稿与提醒</h2>
      <p>在此编辑你的找货想法（切换页面会保留，退出登录或关闭浏览器后清空），可直接跳转 AI 搜索或存为提醒。</p>
      <label className="sr-only" htmlFor="goods-aside-draft">找货需求</label>
      <textarea id="goods-aside-draft" rows={4} maxLength={1000} value={text} onChange={e=>updateDraft(e.target.value)} placeholder="例如：想收 2000 元以内、沙河交易的平板，用来记笔记"/>
      <div className="actions" style={{marginTop:'10px'}}>
        <button type="button" onClick={goSearch}>去 AI 进阶搜索</button>
        {user&&<button type="button" className="secondary" disabled={busy} onClick={prepareReminder}>{busy?'解析中…':'存为商品提醒'}</button>}
      </div>
      {!user&&<p className="hint"><Link href="/login">登录</Link>后可将需求保存为持续提醒。</p>}
      <Feedback error={error}/>
      {notice&&<p className="hint">{notice} · <Link href="/me/subscriptions">查看提醒</Link></p>}
      {confirmOpen&&<form onSubmit={saveReminder} style={{marginTop:'12px',paddingTop:'12px',borderTop:'1px solid var(--line)'}}>
        <label htmlFor="aside-rem-name">提醒名称</label>
        <input id="aside-rem-name" value={saveName} onChange={e=>setSaveName(e.target.value)} maxLength={40} required/>
        <label htmlFor="aside-rem-price">最高价格（元）</label>
        <input id="aside-rem-price" inputMode="decimal" value={price} onChange={e=>setPrice(e.target.value)} placeholder="不限"/>
        <label htmlFor="aside-rem-campus">校区</label>
        <select id="aside-rem-campus" value={campus} onChange={e=>setCampus(e.target.value)}><option value="">不限</option>{dictionaries?.campuses.map(c=><option key={c.code} value={c.code}>{c.name}</option>)}</select>
        <label htmlFor="aside-rem-interval">检查周期</label>
        <select id="aside-rem-interval" value={saveInterval} onChange={e=>setSaveInterval(e.target.value)}><option value="5">每 5 分钟</option><option value="15">每 15 分钟</option><option value="30">每 30 分钟</option><option value="60">每 60 分钟</option></select>
        <div className="actions" style={{marginTop:'10px'}}>
          <button disabled={busy}>{busy?'保存中…':'确认保存'}</button>
          <button type="button" className="text-button" onClick={()=>setConfirmOpen(false)}>取消</button>
        </div>
      </form>}
    </section>
    <section className="panel forum-aside-card">
      <h2>商品提醒</h2>
      <p>有符合条件的新商品上架或更新时接收站内通知。</p>
      <Link className="forum-reminder-link" href="/me/subscriptions">查看我的商品提醒 <span aria-hidden="true">→</span></Link>
    </section>
  </aside>;
}

export function List({mode}){
  const {user}=useAuth(),router=useRouter(),pathname=usePathname(),params=useSearchParams(),dictionaries=useDictionaries();
  const query=params.toString();const endpoint=mode==='owner'?'/api/v1/me/goods':mode==='admin'?'/api/v1/admin/goods':'/api/v1/goods';
  const data=useData(`goods:${mode}:${query}:${user?.id}`,()=>request(endpoint+(query?'?'+query:'')));
  const back=pathname+(query?'?'+query:'');
  function onPage(page){const next=new URLSearchParams(query);next.set('page',page);router.push(`${pathname}?${next}`);}
  const panel=<section className={`panel${mode==='public'?' forum-panel':''}`}><div className="panel-heading"><div><h1>{mode==='owner'?'我的商品':mode==='admin'?'商品管理':'校园二手'}</h1><p className="muted">校内闲置物品，查看真实价格与交易地点。</p></div>{user&&<Link className="button" href="/goods/new">发布商品</Link>}</div>
    <Filters key={query} params={params} dictionaries={dictionaries.value} mode={mode} onSubmit={next=>router.push(`${pathname}${next.size?'?'+next:''}`)}/><Failure data={dictionaries}/><Failure data={data}/>
    {data.value&&<><p className="muted">共 {data.value.total} 件商品</p><ul className="goods-list">{data.value.items.map(g=>{const target=mode==='owner'?`/me/goods/${g.id}`:mode==='admin'?`/admin/goods/${g.id}`:`/goods/${g.id}`;return <li key={g.id}>
      {g.images[0]&&<Link href={`${target}?return_to=${encodeURIComponent(back)}`} className="goods-thumbnail"><img src={g.images[0].url} alt={g.images[0].name} loading="lazy"/></Link>}
      <div className="goods-list-copy"><div className="topic-title"><Link href={`${target}?return_to=${encodeURIComponent(back)}`}>{g.title}</Link><span className={`tag ${g.state!=='on_sale'?'warning':''}`}>{states[g.state]}</span>{g.moderation==='restricted'&&<span className="tag warning">管理限制</span>}</div>
      <p className="goods-price">{g.price_cents===0?'免费':`¥ ${centsToYuan(g.price_cents)}`}</p><p className="muted">{dictionaries.value?.categories.find(c=>c.id===g.category_id)?.name||'商品'} · {dictionaries.value?.campuses.find(c=>c.code===g.campus_code)?.name||g.campus_code} · {conditions[g.condition_code]}{g.location_text&&` · ${g.location_text}`}</p><p className="topic-excerpt">{g.description}</p><p className="muted">{g.seller.nickname} · <Time value={g.created_at}/></p></div>
    </li>;})}</ul>{data.value.items.length===0&&<p className="empty">暂时没有符合条件的商品。</p>}<Pager page={data.value.page} size={data.value.page_size} total={data.value.total} onPage={onPage}/></>}
  </section>;

  return <>{mode!=='admin'&&<GoodsMenu/>}{mode==='public'?<div className="forum-workspace">{panel}<GoodsAside dictionaries={dictionaries.value}/></div>:panel}</>;
}

export function GoodsList({mode='public'}){const content=<Suspense fallback={<p>正在读取商品…</p>}><List mode={mode}/></Suspense>;return mode==='public'?content:<Protected admin={mode==='admin'}>{content}</Protected>;}
