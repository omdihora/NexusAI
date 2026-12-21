import {normalizeCommand} from '../../services/voiceCommandRouter.js';
import {DIFFICULTIES,QUESTION_COUNTS,DURATIONS,INTERVIEW_LANGUAGES} from '../interview/utils/interviewConfig.js';

const words=['zero','one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve','thirteen','fourteen','fifteen','sixteen','seventeen','eighteen','nineteen','twenty'];
export const questions={
  interviewType:'Which interview category, for example AI ML or Python?',
  questionCount:'How many questions? Choose five, ten, fifteen or twenty.',
  difficulty:'Which difficulty? Beginner, intermediate, advanced or adaptive?',
  securityMode:'Which security mode? Practice, Standard or Strict?',
};
export const missing=values=>Object.keys(questions).find(key=>!values[key]);
export function parseInterview(raw,categories,pending){
  const values={};
  const t=' '+normalizeCommand(raw).replace(/\b(?:a i|ai) (?:m l|ml)\b|\baiml\b|\bmachine learning\b/g,'ai ml')
    .replace(/\b[a-z]+\b/g,w=>words.includes(w)?String(words.indexOf(w)):w)+' ';
  const has=s=>t.includes(' '+normalizeCommand(s)+' ');
  const category=categories.find(c=>c.id==='ai_ml' && has(c.id)) || [...categories].sort((a,b)=>b.id.length-a.id.length).find(c=>has(c.id)||has(c.label));
  if(category) values.interviewType=category.id;
  const level=DIFFICULTIES.find(d=>has(d.id));
  if(level) values.difficulty=level.id;
  const mode=['strict','standard','practice'].find(has);
  if(mode) values.securityMode=mode;
  const language=INTERVIEW_LANGUAGES.find(l=>has(l.label)) || INTERVIEW_LANGUAGES.find(l=>has(l.label.split(' (')[0]));
  if(language) values.language=language.code;
  const duration=t.match(/ (\d+) minutes? /);
  if(duration){
    if(!DURATIONS.includes(+duration[1])) throw Error('Choose a duration of '+DURATIONS.join(', ')+' minutes.');
    values.durationMinutes=+duration[1];
  }
  const count=t.match(/ (\d+) questions? /) || t.match(/ questions? (?:to |at )?(\d+) /) ||
    t.match(/ (?:make it|change it to|set it to) (\d+) /) ||
    (pending==='questionCount' && !duration && t.match(/ (\d+) /));
  if(count){
    if(!QUESTION_COUNTS.includes(+count[1])) throw Error(questions.questionCount);
    values.questionCount=+count[1];
  }
  return values;
}
export function interviewRequest(text){
  return /\binterview\b/.test(text) && /\b(start|begin|configure|setup|set up|prepare|practice|conduct|usual|questions|take)\b/.test(text)
    && !/\b(end|cancel|pause|resume|stop)\b/.test(text);
}
