import os,requests
MODELS={'groq':('Groq · GPT OSS','openai/gpt-oss-20b','GROQ_API_KEY','https://api.groq.com/openai/v1/chat/completions'),'openrouter':('OpenRouter · Free router','openrouter/free','OPENROUTER_API_KEY','https://openrouter.ai/api/v1/chat/completions'),'gemini':('Gemini · Flash Lite','gemini-2.5-flash-lite','GEMINI_API_KEY','https://generativelanguage.googleapis.com/v1beta/openai/chat/completions')}
def catalog():
    return [{'id':k,'name':v[0],'model':v[1],'available':bool(os.getenv(v[2])) and (k=='openrouter' or os.getenv('CONFIRM_'+k.upper()+'_FREE','false').lower()=='true')} for k,v in MODELS.items()]
def reply(provider,messages):
    if provider not in MODELS or not any(x['id']==provider and x['available'] for x in catalog()): raise ValueError('Provider not enabled. Configure a free-tier key first.')
    _,model,key,url=MODELS[provider]
    r=requests.post(url,headers={'Authorization':'Bearer '+os.environ[key]},json={'model':model,'messages':messages,'max_tokens':1024},timeout=45)
    if r.status_code!=200: raise ValueError(f'Provider unavailable (HTTP {r.status_code}). No paid fallback was used.')
    return r.json()['choices'][0]['message']['content']
