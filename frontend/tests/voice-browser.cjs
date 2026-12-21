// Run after npm run build with playwright-core and Chrome. API and audio are fixtures.
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const path=require('node:path');
const origin=process.env.VOICE_TEST_ORIGIN || 'http://localhost:4173';
const local=!process.env.VOICE_TEST_ORIGIN;

(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  const page=await browser.newPage({viewport:{width:1350,height:850}});
  page.setDefaultTimeout(12000);
  const errors=[],calls=[],posts=[];
  let draft;
  page.on('dialog',d=>d.accept());
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url());
    const key=url.pathname.replace(/^\/api\/(v1\/)?/,'');
    if(url.pathname.startsWith('/api/')){
      calls.push(key);
      const body=route.request().postDataJSON?.()||{};
      if(route.request().method()==='POST' || route.request().method()==='PATCH'){
        posts.push([key,body]);
        if(key==='agent/resolve-field/') draft={id:'draft',kind:'interview',values:body.values};
        if(key.endsWith('/cancel/')) draft=null;
      }
      const response={
        'auth/bootstrap/':{csrf:'test',user:{id:42,username:'tester',location_consent_status:'denied',preferences:{}}},
        'voice/preferences/':{nickname:'Nova',language:'en-IN',spoken:true,continuous:false,wake:true,rate:1,pitch:1},
        'voice/profile/':{enrolled:false},
        'interviews/categories/':{categories:[{id:'ai_ml',label:'AI / ML Interview'},{id:'python',label:'Python'}]},
        'agent/workflows/':draft?[draft]:[],'agent/resolve-field/':draft,'agent/execute/':{session_id:'test'},
        'assistant/habits/':{habits:[{id:1,title:'Stretch'}],habit:{id:1,title:'Stretch'}},
        'assistant/habits/1/checkin/':{habit:{id:1,completed_today:true}},
        'assistant/reminders/':{reminder:{id:2}},
        'research/':{report:'A report',sources:[]},
        'conversations/':[], 'notifications/':[], 'models/':{models:['Alpha','Beta','Gamma'].map(name=>({name,id:name,provider:'test',available:true})),providers:[]},
        'arena/':[],
        'agent/interpret/':{type:'CONVERSATION',response:'A test response.'},
        'interviews/test/start/':{session:{practice_mode:'audio_only',language:'en-IN',security_mode:'practice',
          consents:{camera:false,microphone:true}},current_question:{id:1,question:'Explain a closure.'}},
      }[key] || {};
      return route.fulfill({json:response,headers:{'Access-Control-Allow-Origin':origin,
        'Access-Control-Allow-Credentials':'true','Access-Control-Allow-Headers':route.request().headers()['access-control-request-headers']||'*',
        'Access-Control-Allow-Methods':'GET,POST,PATCH,DELETE,OPTIONS'}});
    }
    if(url.origin!==origin) return route.abort();
    if(!local) return route.continue();
    const root=path.resolve('dist');
    const filename=path.resolve(root,route.request().isNavigationRequest()?'index.html':url.pathname.slice(1));
    if(!filename.startsWith(root+path.sep) || !require('fs').existsSync(filename)) return route.abort();
    return route.fulfill({path:filename});
  });
  await page.addInitScript(()=>{
    window.starts=0;
    window.spoken=[];
    window.SpeechRecognition=class {
      start(){
        if(window.mic) throw Error('Duplicate microphone');
        window.starts++; window.mic=this;
        this.onstart?.();
      }
      abort(){if(window.mic===this)window.mic=null;this.onend?.()}
    };
    window.emit=(value,final=true)=>{
      const mic=window.mic;
      mic.finals ||= [];
      const result=Object.assign([{transcript:value}],{isFinal:final});
      const event={resultIndex:mic.finals.length,results:[...mic.finals,result]};
      if(final) mic.finals.push(result);
      mic.onresult(event);
      if(final) mic.onresult(event);
    };
    Object.defineProperty(window,'speechSynthesis',{value:{
      speaking:false, getVoices:()=>[],cancel(){this.speaking=false},
      speak(u){
        this.speaking=true;
        window.spoken.push(u.text);
        if(window.mic) window.emit('Open admin panel');
        setTimeout(()=>{this.speaking=false;u.onend?.()},55);
      },
    }});
    Object.defineProperty(navigator,'permissions',{value:{query:async()=>({state:'granted'})}});
    Object.defineProperty(navigator,'mediaDevices',{value:{
      enumerateDevices:async()=>[],getUserMedia:async()=>new AudioContext().createMediaStreamDestination().stream,
    }});
  });
  const ready=()=>page.waitForFunction(()=>!!window.mic);
  const say=async text=>{await ready();await page.evaluate(t=>window.emit(t),text)};
  async function check(text,route,selector){
    const previous=await page.evaluate(()=>spoken.length);
    await page.waitForTimeout(520);
    await say(text);
    await page.waitForURL(origin+route);
    await page.locator(selector).first().waitFor();
    await ready();
    assert.equal(await page.evaluate(()=>spoken.length),previous+1);
    console.log('PASS',text,route);
  }
  try {
    await page.goto(origin+'/app/chat');
    await page.locator('button[aria-label*="Voice input" i]').first().click();
    await ready();
    assert.equal(await page.getByText('Voice diagnostics',{exact:true}).count(),0);
    const aura=page.locator('.voice-aura');
    await aura.waitFor();
    assert.deepEqual(await aura.boundingBox(),{x:0,y:0,width:1350,height:850});
    assert.equal(await aura.evaluate(el=>getComputedStyle(el).pointerEvents),'none');
    assert.equal(await page.locator('.voice-dock').getAttribute('data-phase'),'listening');
    if(process.env.AGENT_TEST){
      const talk=async t=>{await say(t);await ready();console.log(t,await page.evaluate(()=>spoken.at(-1)))};
      const field=k=>page.locator('[data-agent-field="interview.'+k+'"]').inputValue();
      await talk('Search conversation history for Python');
      assert(await page.locator('input').evaluateAll(els=>els.some(el=>el.value==='Python')));
      await talk('Open Settings, change the theme to dark, change your nickname to Jarvis and set the AI language to Hindi.');
      assert(posts.some(([k,b])=>k==='voice/preferences/' && b.nickname==='Jarvis'));
      await talk('Create a habit called Stretch and complete it');
      assert(posts.some(([k])=>k.endsWith('/checkin/')));
      await talk('Remind me to practice tomorrow at 8 AM');
      assert(posts.some(([k])=>k==='assistant/reminders/'));
      await talk('Open Model Arena and select models Beta and Gamma');
      assert.equal(await page.getByRole('button',{name:'Gamma',exact:true}).getAttribute('aria-pressed'),'true');
      assert.equal(await page.getByRole('button',{name:'Alpha',exact:true}).getAttribute('aria-pressed'),'false');
      await talk('Start deep research');
      await talk('Quantum computing');
      assert(posts.some(([k,b])=>k==='research/' && b.topic==='Quantum computing'));
      await talk('Click Add source');
      await talk('Click nonexistent button');
      assert.match(await page.evaluate(()=>spoken.at(-1)),/could not identify/);
      await talk('Hi Nova, open Interview Studio and immediately start an AI/ML interview with five questions');
      assert.equal(await field('interviewType'),'ai_ml');
      assert.equal(await field('questionCount'),'5');
      assert.match(await page.evaluate(()=>spoken.at(-1)),/difficulty/);
      await talk('Advanced, and change questions to ten');
      assert.equal(await field('questionCount'),'10');
      assert.equal(await field('difficulty'),'advanced');
      assert.match(await page.evaluate(()=>spoken.at(-1)),/security/);
      await talk('Pause workflow');
      await talk('Resume workflow');
      await talk('Cancel workflow');
      assert.equal(draft,null);
      await talk('Start AI ML interview with five questions at advanced difficulty');
      await page.reload();
      await page.getByRole('button',{name:'Voice assistant',exact:true}).click();
      await page.getByText('Resume',{exact:true}).click();
      await page.getByText(/Which security mode/).first().waitFor();
      await page.getByText('Talk now',{exact:true}).click();
      await talk('Practice');
      await page.setViewportSize({width:360,height:720});
      assert.equal(await page.locator('.voice-caption').count(),0);
      assert.equal(await page.locator('.voice-card').evaluate(el=>el.scrollWidth<=el.clientWidth),true);
      assert.deepEqual(await aura.boundingBox(),{x:0,y:0,width:360,height:720});
      await page.emulateMedia({reducedMotion:'reduce'});
      assert.equal(await aura.evaluate(el=>getComputedStyle(el).animationName),'none');
      await page.setViewportSize({width:1350,height:850});
      await page.getByText('Check devices and start',{exact:true}).click();
      await page.waitForURL(origin+'/interview/practice/test');
      await ready();
      assert.equal(posts.filter(([k])=>k==='agent/execute/').length,1);
      assert(posts.some(([k])=>k==='interviews/test/start/'));
      assert.deepEqual(errors,[]);
      console.log('PASS workflow, refresh and interview handoff');
      return;
    }
    await page.evaluate(()=>window.emit('Open settings',false));
    assert.equal(page.url(),origin+'/app/chat');
    await check('Open Settings.','/app/settings','h1:has-text("Settings")');
    await check('Go to Home.','/','h1');
    await check('Open Interview Studio.','/interview','h2:has-text("Recent Interviews")');
    await check('Open Nexus Live.','/live','[placeholder*="Nexus Live"]');
    await check('Start a new chat.','/app/chat','textarea');
    await say('Dictate my unsent draft');
    await page.waitForFunction(()=>document.querySelector('textarea')?.value==='my unsent draft');
    await ready();
    await check('New chat','/app/chat','textarea');
    await page.waitForFunction(()=>document.querySelector('textarea')?.value==='');
    await page.getByText('Listen for Hi Nova',{exact:true}).click();
    await say('Open settings');
    assert.equal(page.url(),origin+'/app/chat');
    await check('Hi Nova, open Settings.','/app/settings','h1:has-text("Settings")');
    await check('Open Interview Studio.','/interview','h2:has-text("Recent Interviews")');
    await page.getByText('Listen for Hi Nova',{exact:true}).click();
    await say('Hi Nova');
    await page.waitForFunction(()=>spoken.at(-1)==="Yes, I'm listening.");
    await check('Open Settings.','/app/settings','h1:has-text("Settings")');
    await say('Open admin panel.');
    await ready();
    assert.equal(page.url(),origin+'/app/settings');
    assert.equal(await page.evaluate(()=>spoken.at(-1)),'Access denied.');
    assert.equal(calls.some(x=>x.includes('voice/commands/')),false);
    await page.evaluate(()=>window.mic.abort());
    await ready();
    await say('Explain closures.');
    await ready();
    assert.equal(await page.evaluate(()=>spoken.at(-1)),'A test response.');
    await page.evaluate(()=>{
      const original=speechSynthesis.speak;
      speechSynthesis.speak=u=>{speechSynthesis.speak=original;u.onerror()};
    });
    await say('Can you hear me?');
    await ready();
    await page.waitForTimeout(31000);
    await check('Open Interview Studio.','/interview','h2:has-text("Recent Interviews")');
    await page.evaluate(()=>mic.onerror({error:'network'}));
    await ready();
    await check('Open Settings.','/app/settings','h1:has-text("Settings")');
    await page.evaluate(()=>{
      Object.defineProperty(document,'hidden',{configurable:true,value:true});
      document.dispatchEvent(new Event('visibilitychange'));
    });
    assert.equal(await page.evaluate(()=>!!window.mic),false);
    await page.evaluate(()=>{
      delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await ready();
    await say('Stop listening.');
    await aura.waitFor({state:'detached'});
    await page.waitForTimeout(700);
    assert.equal(await page.evaluate(()=>!!window.mic),false);
    await page.getByText('Talk now',{exact:true}).click();
    await ready();
    await page.evaluate(()=>mic.onerror({error:'network'}));
    await page.getByRole('button',{name:'Stop listening',exact:true}).click();
    await page.waitForTimeout(1500);
    assert.equal(await page.evaluate(()=>!!window.mic),false);
    await page.getByText('Talk now',{exact:true}).click();
    await ready();
    await page.getByRole('button',{name:'Close',exact:true}).last().click();
    await page.waitForTimeout(600);
    assert.equal(await page.evaluate(()=>!!window.mic),false);
    await page.getByRole('button',{name:'Voice assistant',exact:true}).click();
    console.log('PASS 31s silence, network recovery, tab resume, stop command, cancelled retry and close');
    await page.getByText('Voice settings',{exact:true}).first().click();
    await page.locator('aside select').first().selectOption('15');
    await page.getByText('Talk now',{exact:true}).click();
    await ready();
    await page.waitForTimeout(15500);
    await say('Open Interview Studio.');
    await page.waitForTimeout(400);
    assert.equal(page.url(),origin+'/app/settings');
    assert.equal(await page.locator('aside [role=status]').innerText(),'Listening for Hi Nova');
    console.log('PASS playback error recovery, standby on inactivity and no production diagnostics');
    await page.evaluate(()=>mic.onerror({error:'not-allowed'}));
    await page.waitForTimeout(600);
    assert.equal(await page.evaluate(()=>!!window.mic),false);
    await page.evaluate(()=>{window.SpeechRecognition=window.webkitSpeechRecognition=undefined});
    await page.getByText('Talk now',{exact:true}).click();
    await page.getByText(/unavailable in this browser/).first().waitFor();
    console.log('PASS permission, unsupported, standby, restart, duplicate, fallback and admin');
    await page.goto(origin+'/interview/practice/test');
    await ready();
    await say('Open Settings.');
    assert.equal(page.url(),origin+'/interview/practice/test');
    assert.equal(await page.locator('[aria-label="Voice assistant"]').count(),0);
    await say('Hi Nova, pause interview.');
    await page.getByText('Resume by voice',{exact:true}).click();
    await say('Resume interview.');
    await page.waitForFunction(()=>!!window.mic);
    assert(calls.some(x=>x.includes('/resume/')));
    await page.goto(origin+'/interview/practice/test');
    await ready();
    const start=Date.now();
    await page.waitForTimeout(6000);
    await page.evaluate(()=>mic.abort());
    await ready();
    await page.waitForRequest(req=>req.method()==='POST' && req.url().includes('/skip-question/'),{timeout:6500});
    assert(Date.now()-start>=9500);
    console.log('PASS unanswered timeout through native restart');
    assert.deepEqual(errors,[]);
    console.log('PASS interview ownership, pause and resume');
  } catch(e) {
    console.error(page.url(),errors,(await page.locator('body').innerText()).slice(-750));
    throw e;
  } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
