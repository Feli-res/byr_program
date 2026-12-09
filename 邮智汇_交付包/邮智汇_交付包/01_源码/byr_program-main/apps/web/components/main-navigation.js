'use client';
import Link from 'next/link';
import {usePathname} from 'next/navigation';
import {useRealtime} from './realtime';

const items=[
  {href:'/posts',label:'论坛',matches:path=>path==='/' || ['/posts','/me/posts','/me/favorites','/me/reports','/admin/posts','/admin/reports'].some(base=>path===base || path.startsWith(base+'/'))},
  {href:'/goods',label:'商品',matches:path=>['/goods','/me/goods','/admin/goods'].some(base=>path===base || path.startsWith(base+'/'))},
  {href:'/search',label:'搜索',matches:path=>path==='/search' || path.startsWith('/search/')},
  {href:'/messages',label:'消息与提醒',matches:path=>['/messages','/notifications','/me/subscriptions'].some(base=>path===base || path.startsWith(base+'/'))},
];

export function MainNavigation(){
  const path=usePathname()||'';
  const live=useRealtime();
  const unreadTotal=(live.counts?.message_unread_count||0)+(live.counts?.notification_unread_count||0);
  return <nav aria-label="主导航">{items.map(({href,label,matches})=><Link key={href} href={href} aria-current={matches(path)?(path===href?'page':'location'):undefined}>{label}{href==='/messages'&&unreadTotal>0&&<span className="nav-unread-badge" aria-label={`${unreadTotal} 条未读`}>{unreadTotal>99?'99+':unreadTotal}</span>}</Link>)}</nav>;
}
