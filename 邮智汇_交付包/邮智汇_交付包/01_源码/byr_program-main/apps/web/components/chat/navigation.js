'use client';
import {SectionLink} from '../section-link';
import {useRealtime} from '../realtime';

export function Menu(){
  const live=useRealtime();
  const msgCount=live.counts?.message_unread_count||0;
  const notiCount=live.counts?.notification_unread_count||0;
  return <nav className="forum-menu" aria-label="消息导航">
    <SectionLink href="/messages">私聊列表{msgCount>0&&<span className="nav-unread-badge">{msgCount>99?'99+':msgCount}</span>}</SectionLink>
    <SectionLink href="/notifications">站内通知{notiCount>0&&<span className="nav-unread-badge">{notiCount>99?'99+':notiCount}</span>}</SectionLink>
    <SectionLink href="/me/subscriptions">商品提醒</SectionLink>
  </nav>;
}
