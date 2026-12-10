'use client';
import {Suspense,useState} from 'react';
import Link from 'next/link';
import {useRouter,useSearchParams} from 'next/navigation';
import {request} from '../../lib/api';
import {Protected,useAuth} from '../auth';
import {Failure,Time,Pager} from '../shared/content';
import {useData} from '../../lib/use-data';
import {ForumMenu,ManagementGuard,ZoneNav} from './navigation';
import {AnnouncementStrip} from '../announcements';

export function List({mode}){
  const {user}=useAuth(),router=useRouter(),params=useSearchParams();
  const board=params.get('board_id')||'',sort=params.get('sort')||'latest',page=Number(params.get('page')||1),q=params.get('q')||'';
  const [qInput,setQInput]=useState(q);
  const pageSize=20;
  const query=new URLSearchParams({page:String(page),page_size:String(pageSize),sort});if(board)query.set('board_id',board);if(q)query.set('q',q);
  const endpoints={public:'/api/v1/posts',mine:'/api/v1/me/posts',favorites:'/api/v1/me/favorites',admin:'/api/v1/admin/posts'};
  const data=useData(`${mode}:${query}:${user?.id}:${user?.role}`,()=>request(`${endpoints[mode]}?${query}`));
  const boards=useData('boards',()=>request('/api/v1/boards?page_size=100'));
  const title={public:'校园讨论',mine:'我的帖子',favorites:'我的收藏',admin:'帖子管理'}[mode];
  function update(change){const next=new URLSearchParams(params.toString());for(const [key,value] of Object.entries(change)){if(value)next.set(key,String(value));else next.delete(key);}router.push(`?${next}`);}
  function onSearch(e){e.preventDefault();update({q:qInput.trim(),page:1});}
  function clearSearch(){setQInput('');update({q:'',page:1});}
  return <>{mode!=='admin'&&<><ForumMenu/><ZoneNav boards={boards.value?.items||[]} board={board} sort={sort}/></>}<div className="forum-workspace"><section className="panel forum-panel"><div className="panel-heading"><div><h1>{title}</h1><p className="muted">学习交流、校园生活，把有用的信息留在这里。</p></div>{user&&<Link className="button" href="/posts/new">发布帖子</Link>}</div>
    {mode==='admin'&&<form className="forum-search" onSubmit={onSearch}><label className="sr-only" htmlFor="admin-post-search">搜索帖子或作者</label><input id="admin-post-search" type="search" value={qInput} onChange={e=>setQInput(e.target.value)} placeholder="搜索帖子主题/正文或作者账号/昵称"/><button type="submit">搜索</button>{q&&<button type="button" className="secondary" onClick={clearSearch}>清空</button>}</form>}
    <div className="forum-filters"><label>排序<select value={sort} onChange={e=>update({sort:e.target.value,page:1})}><option value="latest">最新发布</option><option value="popular">点赞与讨论</option></select></label><button className="text-button" onClick={data.reload}>刷新列表</button></div>
    <Failure data={boards}/><Failure data={data}/>{data.value&&<><p className="muted">共 {data.value.total} 条帖子</p><ul className="topic-list">{data.value.items.map(post=><li key={post.id}>
      <div className="topic-content"><div className="topic-title">{post.pinned&&<span className="tag">置顶</span>}{post.visibility==='hidden'&&<span className="tag warning">已隐藏</span>}<Link href={mode==='admin'?`/admin/posts/${post.id}`:post.visibility==='hidden'?`/posts/${post.id}/edit`:`/posts/${post.id}`}>{post.title}</Link></div>
      <p className="topic-excerpt">{post.excerpt}</p><div className="topic-meta"><span>{post.author.nickname} · <Time value={post.created_at}/>{post.saved_by_me?' · 已收藏':''}</span></div></div>
      <span className="topic-board">{boards.value?.items.find(b=>b.id===post.board_id)?.name||'板块'}</span><div className="topic-activity"><span>{post.comment_count} 回复 · {post.like_count} 赞</span><span>{post.last_reply?<>最近回复 <Time value={post.last_reply.created_at}/></>:<Time value={post.created_at}/>}</span></div>
    </li>)}</ul>{data.value.items.length===0&&<p className="empty">这里还没有帖子。</p>}<Pager page={data.value.page} size={data.value.page_size} total={data.value.total} onPage={v=>update({page:v})}/></>}
  </section>{mode==='public'&&<ForumAside/>}</div></>;
}

function ForumAside(){
  const router=useRouter();
  const [asideQ,setAsideQ]=useState('');
  function onAsideSearch(e){
    e.preventDefault();
    const q=asideQ.trim();
    if(!q)return;
    router.push('/search?'+new URLSearchParams({q,mode:'semantic'}));
  }
  const smartHref=asideQ.trim()?'/search?'+new URLSearchParams({q:asideQ.trim(),mode:'smart'}):'/search?mode=smart';
  return <aside className="forum-aside" aria-label="论坛信息">
    <AnnouncementStrip/>
    <section className="panel forum-aside-card"><h2>搜索与匹配</h2><p>支持普通搜索（本地语义/关键词）与 AI 进阶搜索。</p><form onSubmit={onAsideSearch} className="forum-search"><label className="sr-only" htmlFor="forum-search-query">搜索帖子或商品</label><input id="forum-search-query" value={asideQ} onChange={e=>setAsideQ(e.target.value)} type="search" placeholder="搜索帖子、商品或描述需求" required/><button type="submit">搜索</button></form><Link className="forum-aside-link" href={smartHref}>进阶搜索（AI） →</Link></section>
    <section className="panel forum-aside-card"><h2>商品提醒</h2><p>保存找货条件，有符合条件的商品时接收站内通知。</p><Link className="forum-reminder-link" href="/me/subscriptions">查看我的商品提醒 <span aria-hidden="true">→</span></Link></section>
  </aside>;
}

export function ForumList({mode='public'}){const content=<Suspense fallback={<p>正在读取列表…</p>}><List mode={mode}/></Suspense>;return mode==='admin'?<ManagementGuard>{content}</ManagementGuard>:mode==='public'?content:<Protected>{content}</Protected>;}
