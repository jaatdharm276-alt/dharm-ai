'use client';

import { useEffect, useState, type FormEvent, type ReactNode } from 'react';

export type DharmNavigationKey = 'home'|'chat'|'agent'|'search'|'news'|'tools'|'workspace'|'memory';
export interface DharmHomeProps {
  brandName?: string;
  tagline?: string;
  creatorName?: string;
  userInitial?: string;
  notificationCount?: number;
  timeZone?: string;
  onSend?: (text: string) => void;
  onMicClick?: () => void;
  onNavigate?: (key: DharmNavigationKey) => void;
}

function Icon({children,size=24}:{children:ReactNode;size?:number}) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;
}
function Lotus({className}:{className?:string}) {
  return <svg className={className} viewBox="0 0 120 110" fill="none" aria-hidden="true">
    <defs><linearGradient id="dharm-lotus-violet" x1="15" y1="8" x2="105" y2="100"><stop stopColor="#C026D3"/><stop offset=".48" stopColor="#7C3AED"/><stop offset="1" stopColor="#2563EB"/></linearGradient><linearGradient id="dharm-lotus-blue" x1="40" y1="20" x2="100" y2="90"><stop stopColor="#38BDF8"/><stop offset="1" stopColor="#1D4ED8"/></linearGradient></defs>
    <path d="M60 7C45 24 37 39 37 53c0 13 10 24 23 29 13-5 23-16 23-29C83 39 75 24 60 7Z" fill="url(#dharm-lotus-violet)" stroke="#fff" strokeWidth="3"/>
    <path d="M35 31C17 38 8 51 11 65c3 12 16 19 34 20-8-15-12-33-10-54Z" fill="url(#dharm-lotus-violet)" stroke="#fff" strokeWidth="3"/>
    <path d="M85 31c18 7 27 20 24 34-3 12-16 19-34 20 8-15 12-33 10-54Z" fill="url(#dharm-lotus-blue)" stroke="#fff" strokeWidth="3"/>
    <path d="M43 56C25 51 13 58 9 73c13 10 30 12 47 7-8-6-12-14-13-24Z" fill="url(#dharm-lotus-violet)" stroke="#fff" strokeWidth="3"/>
    <path d="M77 56c18-5 30 2 34 17-13 10-30 12-47 7 8-6 12-14 13-24Z" fill="url(#dharm-lotus-blue)" stroke="#fff" strokeWidth="3"/>
    <path d="M15 85c27 15 63 15 90 0-22 25-68 25-90 0Z" fill="url(#dharm-lotus-violet)" stroke="#fff" strokeWidth="3"/>
  </svg>;
}
function Flag(){return <svg className="dharm-india-flag" viewBox="0 0 60 36" role="img" aria-label="Indian flag"><rect width="60" height="12" fill="#FF9933"/><rect y="12" width="60" height="12" fill="#fff"/><rect y="24" width="60" height="12" fill="#138808"/><circle cx="30" cy="18" r="5" fill="none" stroke="#000080" strokeWidth="1.5"/><circle cx="30" cy="18" r="1" fill="#000080"/>{Array.from({length:12},(_,i)=><path key={i} d="M30 13v10" stroke="#000080" strokeWidth=".5" transform={`rotate(${i*30} 30 18)`}/>)}</svg>}
function DeviceScreen(){return <div className="dharm-device-screen"><Lotus className="dharm-device-logo"/><div className="dharm-device-name">DHARM AI</div></div>}

const navItems: {key:DharmNavigationKey;label:string;icon:ReactNode}[]=[
  {key:'home',label:'Home',icon:<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7h-6v7H4a1 1 0 0 1-1-1z"/>},
  {key:'chat',label:'Chat',icon:<><path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5 9 9 0 0 1-4-.9L3 21l1.9-5.5a8.5 8.5 0 1 1 16.1-4z"/><path d="M8 11h.01M12 11h.01M16 11h.01"/></>},
  {key:'agent',label:'Agent',icon:<><rect x="4" y="7" width="16" height="13" rx="4"/><path d="M12 3v4M9 13h.01M15 13h.01M9 17h6M2 11v5M22 11v5"/></>},
  {key:'search',label:'Search',icon:<><circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5 5"/></>},
  {key:'news',label:'News',icon:<><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 8h4v4H7zM14 8h3M14 12h3M7 16h10"/></>},
  {key:'tools',label:'Tools',icon:<><path d="m14 7 3-3a4 4 0 0 1 0 6l-3 3M10 17l-3 3a4 4 0 0 1 0-6l3-3M8 8l8 8M16 8l-8 8"/></>},
  {key:'workspace',label:'Workspace',icon:<><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v10H3z"/><path d="M3 10h18"/></>},
  {key:'memory',label:'Memory',icon:<><path d="M12 3a3 3 0 0 0-5 2 3 3 0 0 0-3 4 3 3 0 0 0 0 5 3 3 0 0 0 3 4 3 3 0 0 0 5 2z"/><path d="M12 3a3 3 0 0 1 5 2 3 3 0 0 1 3 4 3 3 0 0 1 0 5 3 3 0 0 1-3 4 3 3 0 0 1-5 2zM8 9h2M14 9h2M8 15h2M14 15h2M12 7v10"/></>}
];

export default function DharmHome({brandName='Dharm AI',tagline='ज्ञान, समाधान और सहयोग — हमेशा आपके साथ...',creatorName='Dharmraj Jat',userInitial='D',notificationCount=3,timeZone='Asia/Kolkata',onSend,onMicClick,onNavigate}:DharmHomeProps){
  const [active,setActive]=useState<DharmNavigationKey>('home');
  const [message,setMessage]=useState('');
  const [clock,setClock]=useState('');
  const [date,setDate]=useState('');
  useEffect(()=>{
    const update=()=>{
      const now=new Date();
      setClock(new Intl.DateTimeFormat('en-US',{timeZone,hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:true}).format(now));
      setDate(new Intl.DateTimeFormat('hi-IN',{timeZone,weekday:'long',day:'numeric',month:'long',year:'numeric'}).format(now));
    };
    update();
    const id=window.setInterval(update,1000);
    return ()=>window.clearInterval(id);
  },[timeZone]);
  const send=(event:FormEvent<HTMLFormElement>)=>{event.preventDefault();const text=message.trim();if(!text)return;onSend?.(text);setMessage('');};
  const fullscreen=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}catch{/* Browser may deny fullscreen. */}};
  return <main className="dharm-home">
    <div className="dharm-bg" aria-hidden="true"><div className="dharm-window dharm-window-left"/><div className="dharm-window dharm-window-right"/><div className="dharm-plant dharm-plant-left"/><div className="dharm-plant dharm-plant-right"/><div className="dharm-floor"/></div>
    <header className="dharm-brand"><Lotus className="dharm-brand-logo"/><div><div className="dharm-brand-name">{brandName.toUpperCase()}</div><div className="dharm-brand-subtitle">Intelligent Companion</div></div></header>
    <aside className="dharm-sidebar dharm-glass"><nav className="dharm-nav" aria-label="Main navigation">{navItems.map(item=><button key={item.key} type="button" className={`dharm-nav-item ${active===item.key?'dharm-active':''}`} onClick={()=>{setActive(item.key);onNavigate?.(item.key);}} aria-current={active===item.key?'page':undefined} aria-label={item.label}><span className="dharm-nav-icon"><Icon>{item.icon}</Icon></span><span>{item.label}</span></button>)}</nav><div className="dharm-mini-card"><div className="dharm-mini-heading"><Icon><path d="m12 3 1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2z"/></Icon>धर्म AI</div><div className="dharm-mini-subtitle">नया क्या है</div><button type="button" className="dharm-mini-button" onClick={()=>{setActive('news');onNavigate?.('news');}}>देखें</button></div></aside>
    <section className="dharm-hero-card dharm-glass"><div className="dharm-welcome">Welcome to</div><div className="dharm-hero-title">{brandName.toUpperCase()} <span className="dharm-sparkles" aria-hidden="true">✨</span></div><div className="dharm-tagline">{tagline}</div></section>
    <section className="dharm-datetime dharm-glass" aria-label="India date and time"><div className="dharm-date-heading"><Icon><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M16 2v4M8 2v4M3 10h18M8 14h2M14 14h2M8 17h2"/></Icon>आज की तारीख और समय</div><div className="dharm-clock" aria-live="off">{clock||'--:--:-- --'}</div><div className="dharm-date-value">{date||'भारत का स्थानीय समय'}</div><div className="dharm-india-row"><Flag/>भारत (IST)</div></section>
    <div className="dharm-top-controls"><button className="dharm-round-control" type="button" aria-label={`${notificationCount} notifications`}><Icon><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></Icon><span className="dharm-notification-badge">{notificationCount}</span></button><button className="dharm-round-control" type="button" onClick={fullscreen} aria-label="Toggle fullscreen"><Icon><path d="M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3M3 8l6-6M21 8l-6-6M3 16l6 6M21 16l-6 6"/></Icon></button><button className="dharm-round-control dharm-avatar" type="button" aria-label="User profile">{userInitial.slice(0,1).toUpperCase()}</button></div>
    <section className="dharm-orb-scene" aria-label="Dharm AI intelligence visualization"><div className="dharm-ring dharm-ring-cyan"/><div className="dharm-ring dharm-ring-magenta"/><div className="dharm-orbit-node dharm-node-one"><Icon><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 7 9-7"/></Icon></div><div className="dharm-orbit-node dharm-node-two"><Icon><path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5 9 9 0 0 1-4-.9L3 21l1.9-5.5a8.5 8.5 0 1 1 16.1-4z"/><path d="M8 11h.01M12 11h.01M16 11h.01"/></Icon></div><div className="dharm-orbit-node dharm-node-three"><Icon><path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11z"/><path d="m9 12 2 2 4-4"/></Icon></div><div className="dharm-orbit-node dharm-node-four"><Icon><path d="m12 3 1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2z"/></Icon></div><div className="dharm-orb"><Lotus className="dharm-orb-lotus"/></div><div className="dharm-info-panel"><span/><span/><span/></div><div className="dharm-pedestal"/><div className="dharm-chart-plinth"><div className="dharm-chart-bars">{Array.from({length:6},(_,i)=><div className="dharm-bar" key={i}/>)}</div></div></section>
    <div className="dharm-device dharm-laptop" aria-hidden="true"><div className="dharm-laptop-screen"><DeviceScreen/></div><div className="dharm-laptop-base"/></div>
    <div className="dharm-device dharm-phone" aria-hidden="true"><div className="dharm-phone-body"><div className="dharm-phone-screen"><div className="dharm-phone-notch"/><DeviceScreen/></div></div><div className="dharm-phone-stand"/></div>
    <div className="dharm-device dharm-tablet" aria-hidden="true"><div className="dharm-tablet-body"><div className="dharm-tablet-screen"><DeviceScreen/></div></div><div className="dharm-tablet-stand"/></div>
    <div className="dharm-cube-scene" aria-hidden="true"><div className="dharm-cube"><div className="dharm-cube-face dharm-front">AI</div><div className="dharm-cube-face dharm-back">AI</div><div className="dharm-cube-face dharm-right">AI</div><div className="dharm-cube-face dharm-left">AI</div><div className="dharm-cube-face dharm-top">AI</div><div className="dharm-cube-face dharm-bottom">AI</div></div><div className="dharm-cube-disc"/></div>
    <aside className="dharm-chat-card dharm-glass" aria-label="Dharm AI chat"><div className="dharm-chat-header"><div className="dharm-chat-logo"><Lotus/></div><div className="dharm-chat-status"><span className="dharm-online-dot"/>DHARM AI <span>• Online</span></div></div><div className="dharm-chat-greeting"><Icon size={48}><path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5 9 9 0 0 1-4-.9L3 21l1.9-5.5a8.5 8.5 0 1 1 16.1-4z"/><path d="M8 11h.01M12 11h.01M16 11h.01"/></Icon><strong>नमस्ते!</strong><p>मैं आपकी कैसे मदद कर सकता हूँ?</p></div><form className="dharm-chat-form" onSubmit={send}><button type="button" className="dharm-mic-button" aria-label="Voice input" onClick={onMicClick}><Icon><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M8 22h8"/></Icon></button><input className="dharm-chat-input" value={message} onChange={e=>setMessage(e.target.value)} placeholder="अपना सवाल लिखें..." aria-label="अपना सवाल लिखें..."/><button type="submit" className="dharm-send-button" aria-label="Send message"><Icon><path d="M5 12h14M13 5l7 7-7 7"/></Icon></button></form></aside>
    <section className="dharm-features" aria-label="Platform features"><div className="dharm-feature"><svg className="dharm-feature-icon" viewBox="0 0 40 40" aria-hidden="true"><path d="M22 2 7 22h11l-2 16 17-23H21z" fill="#FBBF24" stroke="#EAB308" strokeWidth="1.5"/></svg><strong><span>Fast</span>Response</strong></div><div className="dharm-feature"><svg className="dharm-feature-icon" viewBox="0 0 40 40" aria-hidden="true"><path d="M20 3 35 9v11c0 9-7 14-15 18C12 34 5 29 5 20V9z" fill="#22C55E" stroke="#16A34A" strokeWidth="2"/><path d="m12 20 5 5 11-12" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/></svg><strong><span>Secure</span>&amp; Private</strong></div><div className="dharm-feature"><svg className="dharm-feature-icon" viewBox="0 0 40 40" aria-hidden="true"><path d="M11 29h20a7 7 0 0 0 1-14 12 12 0 0 0-23-2 8 8 0 0 0 2 16z" fill="#60A5FA" stroke="#2563EB" strokeWidth="2"/></svg><strong><span>Cross-Device</span>Support</strong></div></section>
    <div className="dharm-status"><span className="dharm-status-dot"/><span className="dharm-status-text">All Systems Online</span><svg className="dharm-heartbeat" viewBox="0 0 100 35" fill="none" aria-hidden="true"><path d="M0 19h23l8-11 12 22 12-27 10 16h35" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/></svg></div>
    <div className="dharm-credit"><Lotus className="dharm-credit-logo"/><div className="dharm-credit-copy"><div>Powered by <strong>Dharm AI</strong></div><div className="dharm-credit-name">{creatorName}</div></div></div>
    <div className="dharm-cta"><Icon><path d="m12 2 2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5zM19 2l1 3 3 1-3 1-1 3-1-3-3-1 3-1z"/></Icon><div className="dharm-cta-copy"><strong>Your AI Partner</strong>Always With You</div></div>
  </main>;
}
