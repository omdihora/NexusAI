import {useCallback} from 'react';
import {useNavigate} from 'react-router-dom';
import {destinations} from '../services/voiceCommandRouter';
import {api} from '../services/api';

const writes = {
  CREATE_REMINDER:['reminders','natural_text','reminder'],
  CREATE_HABIT:['habits','title','habit'],
  CREATE_GOAL:['goals','title','goal'],
  CREATE_TASK:['tasks','title','task'],
  SAVE_MEMORY:['memories','content','saved'],
  SAVE_JOURNAL:['journal','content','entry'],
};

export function useVoiceActions({user,isAdmin,speak:announce,stop,prefs,onPreferences,current}) {
  const navigate=useNavigate();
  return useCallback(async (action,{value}={},id,silent=false)=>{
    const speak=silent?()=>{}:announce;
    if (!user || !current(id)) return false;
    if (action==='OPEN_ADMIN' && !isAdmin) {
      speak('Access denied.',id);
      return false;
    }
    if (action==='STOP_SPEAKING') { stop(); return true; }
    if (action==='HELLO') { speak('Yes, I can hear you. How can I help?',id); return true; }
    if (action==='GO_BACK') {
      if (window.history.state?.idx>0) navigate(-1);
      else navigate('/app/chat');
      speak('Going back.',id);
      return true;
    }
    if (action==='NEW_CHAT' || action==='OPEN_HISTORY') {
      navigate('/app/chat',{state:{voiceAction:action}});
      speak(action==='NEW_CHAT'?'Starting a new chat.':'Opening chat history.',id);
      return true;
    }
    if (Object.hasOwn(destinations,action)) {
      const [path,name]=destinations[action];
      navigate(path);
      speak('Opening '+name+'.',id);
      return true;
    }
    const changes={
      HINDI:{language:'hi-IN'},GUJARATI:{language:'gu-IN'},ENGLISH:{language:'en-IN'},
      SLOWER:{rate:Math.max(.5,prefs.rate-.2)},NICKNAME:{nickname:value},
    };
    if (Object.hasOwn(changes,action)){
      const saved=await api('voice/preferences/','PATCH',changes[action]);
      if (!current(id)) return false;
      onPreferences(saved);
      speak('Voice preferences saved.',id);
      return true;
    }
    if (!Object.hasOwn(writes,action) || !value) return false;
    const [resource,field,key]=writes[action];
    if(!window.confirm('Save to '+resource+'? '+value)){speak('Cancelled.',id);return false}
    const payload=action==='CREATE_REMINDER'?
      {natural_text:'Remind me to '+value,channels:['in_app']}:{[field]:value};
    const result=await api('assistant/'+resource+'/','POST',payload);
    if(!result?.[key]) throw new Error('Could not confirm that the change was saved.');
    if(!current(id)) return false;
    window.dispatchEvent(new Event('nexus-life-update'));
    speak('Saved to '+resource+'.',id);
    return true;
  },[user,isAdmin,navigate,current,announce,stop,onPreferences,prefs]);
}
