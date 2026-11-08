import React, {useCallback, useEffect, useState} from 'react';
import App from '../app/App';
import Entrance from './Entrance';
import {I18nProvider} from '../i18n';

/** The workspace stays mounted after first entry, including during a cover replay. */
export default function EntryApp(){
  const [open,setOpen]=useState(()=>new URLSearchParams(location.search).get('intro')!=='off');
  const [started,setStarted]=useState(!open);
  const enter=useCallback(()=>{setStarted(true);setOpen(false)},[]);
  useEffect(()=>{
    if(open){window.scrollTo(0,0);return;}
    const id=requestAnimationFrame(()=>{const main=document.getElementById('main');if(main){main.tabIndex=-1;main.focus({preventScroll:true})}window.scrollTo(0,0)});
    return()=>cancelAnimationFrame(id);
  },[open]);
  return <I18nProvider>{started&&<div hidden={open} inert={open}><App onShowEntrance={()=>setOpen(true)}/></div>}{open&&<Entrance onEnter={enter}/>}</I18nProvider>;
}
