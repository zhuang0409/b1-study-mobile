(function(root){
'use strict';
const DAY=86400000;
const dayOf=(at=Date.now())=>new Date(at).toLocaleDateString('sv-SE');
function addDays(date,n){const value=new Date(date+'T12:00:00');value.setDate(value.getDate()+n);return dayOf(value);}
function dayNumber(start,date){return Math.max(1,Math.round((new Date(date+'T00:00:00Z')-new Date(start+'T00:00:00Z'))/DAY)+1);}
function hash(text){let value=2166136261;for(let i=0;i<text.length;i++){value^=text.charCodeAt(i);value=Math.imul(value,16777619);}return (value>>>0).toString(36);}
function migrate(input,date=dayOf()){
 const state=input&&typeof input==='object'?input:{};
 for(const key of ['words','wordAnnotations','writing','reading','speaking','listening','mistakes'])if(!state[key]||typeof state[key]!=='object')state[key]={};
 state.log=Array.isArray(state.log)?state.log:[];
 state.log=state.log.map((event,index)=>({...event,eventId:event.eventId||'legacy-'+hash(JSON.stringify(event))+'-'+index}));
 state.customWords=Array.isArray(state.customWords)?state.customWords:[];
 state.study={startDate:date,days:21,budgetMinutes:180,plans:{},reflections:{},time:{},...state.study};
 state.study.plans=state.study.plans||{};state.study.reflections=state.study.reflections||{};
 state.listening.words=state.listening.words||{};state.listening.drills=state.listening.drills||{};state.listening.exams=state.listening.exams||{};
 state.schemaVersion=2;
 return state;
}
function unique(items){return [...new Set(items)];}
function uniqueWordIds(ids,state,data){const words=new Map([...(data.vocabulary?.entries||[]),...(state.customWords||[])].map(w=>[w.id,w])),seen=new Set();return unique(ids).filter(id=>{const word=words.get(id),key=word&&root.B1Core?root.B1Core.wordKey(word):id;if(seen.has(key))return false;seen.add(key);return true;});}
function repairWordSchedules(state){
 if(state.study.wordScheduleVersion===2)return false;
 const replay={},counts={};
 for(const event of state.log.filter(item=>item.type==='word-review').sort((a,b)=>a.at-b.at)){
   if(!Number.isFinite(event.at)||!['remember','again'].includes(event.choice))continue;
   replay[event.id]=root.B1Core.reviewWord(replay[event.id],event.choice,event.at);counts[event.id]=(counts[event.id]||0)+1;
 }
 for(const[id,rebuilt]of Object.entries(replay)){const current=state.words[id];if(current?.reviews!==counts[id]||current.level<=rebuilt.level)continue;current.scheduleCorrections=[...(current.scheduleCorrections||[]),{at:Date.now(),previousLevel:current.level,previousDue:current.due,reason:'修正同日重复点击造成的间隔增长'}];current.level=rebuilt.level;current.due=Math.min(current.due||rebuilt.due,rebuilt.due);current.updatedAt=Date.now();}
 state.study.wordScheduleVersion=2;return true;
}
function events(state,date){return state.log.filter(item=>item.day===date);}
function summary(state,date,data={}){
 const logs=events(state,date),all=state.log;
 const wordEvents=logs.filter(item=>item.type==='word-review');
 const firstWordDay={};for(const item of all.filter(item=>item.type==='word-review')){if(!firstWordDay[item.id]||item.day<firstWordDay[item.id])firstWordDay[item.id]=item.day;}
 const newIds=unique(wordEvents.filter(item=>firstWordDay[item.id]===date).map(item=>item.id));
 const reviewIds=unique(wordEvents.filter(item=>firstWordDay[item.id]<date||item.isReview).map(item=>item.id));
 const latestWords={};for(const item of wordEvents)latestWords[item.id]=item;
 const remembered=Object.values(latestWords).filter(item=>item.choice==='remember').map(item=>item.id);
 const forgotten=Object.values(latestWords).filter(item=>item.choice==='again').map(item=>item.id);
 const listeningFirst=logs.filter(item=>['listening-drill-submit','listening-exam-submit'].includes(item.type)&&!item.retry);
 const correct=listeningFirst.reduce((n,item)=>n+(item.correct||0),0),questions=listeningFirst.reduce((n,item)=>n+(item.total||0),0);
 const plays={};for(const item of logs.filter(item=>item.type==='audio-play'))plays[item.id]=(plays[item.id]||0)+1;
 const listeningIds=unique(logs.filter(item=>['listening-drill-submit','listening-exam-submit'].includes(item.type)).map(item=>item.id));
 const spoken=logs.filter(item=>item.type==='speaking-answer');
 const written=logs.filter(item=>item.type==='writing-submit');
 const read=logs.filter(item=>item.type==='reading-submit');
 const time={};for(const item of logs.filter(item=>item.type==='study-time'))time[item.module]=(time[item.module]||0)+(item.seconds||0);
 const reflection=state.study.reflections[date]||{};
 return {date,words:{attempts:wordEvents.length,newIds,reviewIds,remembered,forgotten,retention:wordEvents.length?remembered.length/Object.keys(latestWords).length:null},
 listening:{ids:listeningIds,drills:unique(logs.filter(item=>item.type==='listening-drill-submit').map(item=>item.id)),exams:unique(logs.filter(item=>item.type==='listening-exam-submit').map(item=>item.id)),correct,questions,accuracy:questions?correct/questions:null,plays,replayed:Object.entries(plays).filter(([,n])=>n>=2).map(([id,count])=>({id,count})),legacyPracticeCount:logs.filter(item=>['listening-reviewed','listening-check'].includes(item.type)).length},
 speaking:{ids:unique([...spoken,...logs.filter(item=>item.type==='speaking-final-submit')].map(item=>item.id)),segments:unique(spoken.map(item=>item.id+':'+item.part)).length,draftIds:unique(logs.filter(item=>['speaking-draft','speaking-final-draft'].includes(item.type)).map(item=>item.id)),finalIds:unique(logs.filter(item=>item.type==='speaking-final-submit').map(item=>item.id))},
 writing:{ids:unique(written.map(item=>item.id)),words:written.reduce((n,item)=>n+(item.words||0),0),draftIds:unique(logs.filter(item=>item.type==='writing-draft').map(item=>item.id))},
 reading:{ids:unique(read.map(item=>item.id)),startedIds:unique(logs.filter(item=>['reading-start','reading-answer','reading-guidance-start'].includes(item.type)).map(item=>item.id)),scores:read.map(item=>({id:item.id,score:item.score,assessmentMode:item.assessmentMode||'independent'})),reviewCount:logs.filter(item=>item.type==='mistake-review-submit'&&item.kind==='reading').length,sentences:unique(logs.filter(item=>item.type==='reading-sentence-view').map(item=>item.id+':'+item.item)).length,explanations:unique(logs.filter(item=>item.type==='reading-question-view').map(item=>item.id+':'+item.item)).length,vocabulary:unique(logs.filter(item=>item.type==='reading-vocab-added-view').map(item=>item.id+':'+item.item)).length},
 vhs:{entries:logs.filter(item=>['vhs-study','vhs-half-complete','vhs-quiz-complete'].includes(item.type)),halfUnits:unique(logs.filter(item=>item.type==='vhs-half-complete').map(item=>item.id)).length/2},
 time,trackedMinutes:Math.round(Object.values(time).reduce((a,b)=>a+b,0)/60),reportedMinutes:Number.isFinite(reflection.actualMinutes)?reflection.actualMinutes:null,reflection,
 mistakes:Object.values(state.mistakes).filter(item=>dayOf(item.lastAt||item.firstAt||0)===date),logs};
}
function objective(state,kind,sourceId,answers,key,{at=Date.now(),date=dayOf(at),retry=false}={}){
 let correct=0;const items=[];
 for(const [question,expected]of Object.entries(key)){
   const answer=String(answers[question]??'');const right=answer.trim().toLocaleLowerCase('de-DE')===String(expected).trim().toLocaleLowerCase('de-DE');
   if(right)correct++;
   const identifier=kind+':'+sourceId+':'+question;
   let mistake=state.mistakes[identifier];
   if(!right||mistake){
     mistake=mistake||{id:identifier,kind,sourceId,question:String(question),status:'open',firstAt:at,successDays:[],attempts:[]};
     mistake.wrongAnswer=right?mistake.wrongAnswer:answer;mistake.correctAnswer=String(expected);mistake.lastAt=at;mistake.updatedAt=at;
     mistake.attempts=mistake.attempts||[];mistake.attempts.push({at,day:date,answer,correct:right,retry});
     if(!right){mistake.status='open';mistake.successDays=[];}else{mistake.successDays=unique([...(mistake.successDays||[]),date]);if(mistake.successDays.length>=2)mistake.status='resolved';}
     state.mistakes[identifier]=mistake;
   }
   items.push({question,answer,expected:String(expected),correct:right});
 }
 return {correct,total:Object.keys(key).length,score:Math.round(correct/Math.max(1,Object.keys(key).length)*100),items};
}
function qualitative(state,kind,sourceId,feedback,tags,at=Date.now()){
 for(const tag of tags){const id=kind+':'+sourceId+':'+tag;const old=state.mistakes[id];state.mistakes[id]={...(old||{}),id,kind,sourceId,question:tag,label:tag,feedback,status:'open',firstAt:old?.firstAt||at,lastAt:at,updatedAt:at,assessmentSource:'user-recorded-feedback',attempts:[...(old?.attempts||[]),{at,day:dayOf(at),feedback}]};}
}
function importLegacyMistakes(state,data){
 for(const [id,record]of Object.entries(state.reading)){
   const set=data.reading?.sets?.find(item=>item.id===id);if(!record.submitted||!set)continue;
   const missing={};for(const [q,answer]of Object.entries(set.answerKey))if(!state.mistakes['reading:'+id+':'+q]&&String(record.answers?.[q]||'').toLowerCase()!==String(answer).toLowerCase())missing[q]=answer;
   if(Object.keys(missing).length)objective(state,'reading',id,record.answers||{},missing,{at:record.finished||record.submittedAt||Date.now()});
 }
 // The old one-question listening card stored correctness, but not the selected distractor.
 // Preserve that limitation rather than inventing the old answer.
 for(const event of state.log.filter(item=>item.type==='listening-check'&&item.id==='course-notice')){
   const id='listening-legacy:course-notice:1',old=state.mistakes[id];
   if(old?.attempts?.some(item=>item.legacyEventId===event.eventId))continue;
   if(!old&&event.correct)continue;
   if(old&&(old.lastAt||0)>(event.at||0)){
     old.attempts.push({at:event.at,day:event.day,answer:event.correct?'1':'旧版未保存具体选项',correct:Boolean(event.correct),legacyEventId:event.eventId});
   }else{
     objective(state,'listening-legacy','course-notice',{'1':event.correct?'1':'旧版未保存具体选项'},{'1':'1'},{at:event.at||Date.now(),date:event.day});
     state.mistakes[id].attempts.at(-1).legacyEventId=event.eventId;
   }
 }
}
function openMistakes(state){return Object.values(state.mistakes).filter(item=>item.status!=='resolved').sort((a,b)=>(b.attempts?.filter(x=>x.correct===false).length||0)-(a.attempts?.filter(x=>x.correct===false).length||0)||(b.lastAt||0)-(a.lastAt||0));}
function vhsProgress(state){
 const completed=unique(state.log.filter(x=>x.type==='vhs-half-complete'&&/^vhs-l(?:0[1-9]|1[0-5])-[ab]$/.test(x.id)).map(x=>x.id));
 const nextIndex=Array.from({length:30},(_,i)=>i).find(i=>!completed.includes('vhs-l'+String(Math.floor(i/2)+1).padStart(2,'0')+'-'+(i%2?'b':'a')));
 const quiz=state.log.some(x=>x.type==='vhs-quiz-complete');
 const next=nextIndex===undefined?(quiz?{kind:'done',id:'vhs-done',lesson:16,label:'VHS正课与课程Quiz已完成'}:{kind:'quiz',id:'vhs-quiz16',lesson:16,label:'第16课 · Quiz'}):{kind:'lesson',id:'vhs-l'+String(Math.floor(nextIndex/2)+1).padStart(2,'0')+'-'+(nextIndex%2?'b':'a'),lesson:Math.floor(nextIndex/2)+1,half:nextIndex%2?'b':'a',label:'第'+(Math.floor(nextIndex/2)+1)+'课 · '+(nextIndex%2?'后半节':'前半节')};
 return {completedIds:completed,completedHalves:completed.length,lessonUnits:completed.length/2,totalLessons:15,quizLesson:16,quizCompleted:quiz,next};
}
function allocateVhs(minutes,{fullRead=false,fullWrite=false,exam=false}={}){
 const floors={vocabulary:20,listening:exam?40:30,summary:10,writing:fullWrite?60:10,speaking:10,reading:fullRead?65:15};let needed=Math.max(0,25-minutes.vhs);
 for(let round=0;needed&&round<10;round++)for(const key of Object.keys(floors)){const take=Math.min(5,needed,Math.max(0,minutes[key]-floors[key]));minutes[key]-=take;minutes.vhs+=take;needed-=take;}
 return minutes;
}
function buildPlan(state,date,data,{budgetMinutes,fatigue}={}){
 const day=dayNumber(state.study.startDate,date),phase=day<=7?'听辨基础与题型':day<=14?'B1 强化与限时':'整套模拟与查漏补缺';
 const recentDates=[1,2,3].map(offset=>addDays(date,-offset));const recent=recentDates.map(d=>summary(state,d,data));
 const remembered=recent.reduce((n,item)=>n+item.words.remembered.length,0),wordTotal=recent.reduce((n,item)=>n+item.words.remembered.length+item.words.forgotten.length,0),retention=wordTotal?remembered/wordTotal:null;
 const listenCorrect=recent.reduce((n,item)=>n+item.listening.correct,0),listenTotal=recent.reduce((n,item)=>n+item.listening.questions,0),listenAccuracy=listenTotal?listenCorrect/listenTotal:null;
 const tired=fatigue??state.study.reflections[addDays(date,-1)]?.fatigue??2;
 const budget=Math.max(30,Math.min(300,Number(budgetMinutes)||state.study.budgetMinutes||180));
 const errors=openMistakes(state),todaySummary=summary(state,date,data);
 let newTarget=day<=7?40:day<=14?15:0;const reasons=['第一周每天40个新词；第二周15个；第三周以旧词和错词复习为主。'];
 if(retention!==null&&retention<.65){newTarget=Math.floor(newTarget*.5);reasons.push('最近词汇自评记忆率低于65%，减少新词，优先复习。');}
 if(tired>=4){newTarget=Math.floor(newTarget*.5);reasons.push('你反馈比较疲劳，降低新内容量，增加旧错题复盘。');}
 const starter=uniqueWordIds(data.vocabulary?.starterIds||[],state,data);
 const wordLookup=new Map([...(data.vocabulary?.entries||[]),...(state.customWords||[])].map(w=>[w.id,w]));
 const knownKeys=new Set(Object.keys(state.words).filter(id=>wordLookup.has(id)).map(id=>root.B1Core.wordKey(wordLookup.get(id))));
 const newIds=uniqueWordIds([...todaySummary.words.newIds,...starter.filter(id=>!state.words[id]&&!knownKeys.has(root.B1Core.wordKey(wordLookup.get(id))))],state,data).filter(id=>wordLookup.has(id)).slice(0,newTarget);
 const newSet=new Set(newIds);const at=new Date(date+'T23:59:59').getTime();
 const reviewed=Object.entries(state.words).filter(([id])=>wordLookup.has(id)&&!newSet.has(id)).sort((a,b)=>Number(Boolean(b[1].error))-Number(Boolean(a[1].error))||(a[1].due||0)-(b[1].due||0));
 const due=reviewed.filter(([,record])=>record.error||(record.due||0)<=at);
 const reviewLimit=(day<=7?60:day<=14?100:120)+(retention!==null&&retention<.65?20:0),reviewFloor=day<=7?40:day<=14?80:100;
 const reviewIds=uniqueWordIds([...due.map(([id])=>id),...reviewed.map(([id])=>id)],state,data).filter(id=>!newIds.some(other=>root.B1Core.wordKey(wordLookup.get(other))===root.B1Core.wordKey(wordLookup.get(id)))).slice(0,Math.min(reviewLimit,Math.max(due.length,Math.min(reviewFloor,reviewed.length))));
 const drillBank=data.drills?.drills||[];
 const count=listenAccuracy!==null&&listenAccuracy<.6?2:listenAccuracy!==null&&listenAccuracy>=.85&&tired<4?4:3;
 if(listenAccuracy!==null&&listenAccuracy<.6)reasons.push('最近听力首答正确率低于60%，明日减少新段落，增加错误题型和精听重播。');
 const attempted=new Set(Object.keys(state.listening.drills));
 const preferred=drillBank.filter(item=>item.day<=Math.min(day,21)&&!attempted.has(item.id));
 const untried=drillBank.filter(item=>!attempted.has(item.id));
 const drillIds=unique([...preferred.map(item=>item.id),...untried.map(item=>item.id)]).slice(0,count);
 const replayCounts={};for(const item of state.log.filter(item=>item.type==='audio-play'))replayCounts[item.id]=(replayCounts[item.id]||0)+1;
 const hardDrills=Object.entries(replayCounts).filter(([id,count])=>count>=3&&drillBank.some(x=>x.id===id)).sort((a,b)=>b[1]-a[1]).map(([id])=>id);
 const listeningReview=unique([...errors.filter(item=>item.kind==='listening-drill').map(item=>item.sourceId),...hardDrills]).slice(0,listenAccuracy!==null&&listenAccuracy<.6?2:1);
 if(!listeningReview.length){const prior=Object.values(state.listening.drills).sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0));if(prior[0])listeningReview.push(prior[0].id);}
 const examDay=[4,8,12,16,20].includes(day)&&budget>=120;const exams=data.exams?.exams||[];
 const exam=examDay?(exams.find(item=>!state.listening.exams[item.id]?.submitted)||exams[(Math.floor(day/4)-1)%Math.max(1,exams.length)]):null;
 const fullRead=[1,4,8,11,15,18,20].includes(day)&&budget>=150;
 const readingSets=data.reading?.sets||[];
 const readingSet=readingSets.find(item=>item.guided&&!state.reading[item.id]?.submitted)||readingSets.find(item=>!state.reading[item.id]?.submitted)||readingSets.find(item=>item.guided)||readingSets[0];
 const fullWrite=[7,14,21].includes(day)&&budget>=150;const writingTasks=data.writing?.tasks||[];
 const writingErrors=errors.filter(item=>item.kind==='writing');
 let writingIds=[];
 if(fullWrite){const next=writingTasks.find(item=>item.origin!=='simulated'&&!state.writing[item.id]?.submitted)||writingTasks.find(item=>!state.writing[item.id]?.submitted)||writingTasks[0];writingIds=writingTasks.filter(item=>item.sourceId===next?.sourceId).map(item=>item.id).slice(0,3);}
 else {const weak=writingErrors[0];const next=weak?writingTasks.find(item=>item.id===weak.sourceId):writingTasks.find(item=>item.origin!=='simulated'&&!state.writing[item.id]?.submitted)||writingTasks.find(item=>!state.writing[item.id]?.submitted)||writingTasks[(day-1)%Math.max(1,writingTasks.length)];if(next)writingIds=[next.id];}
 const topics=data.speakingTopics||[];const speakingWeak=errors.find(item=>item.kind==='speaking');const nextTopic=topics.find(item=>item.id===speakingWeak?.sourceId)||topics[(day-1)%Math.max(1,topics.length)];
 let minutes=fullWrite?{vocabulary:20,listening:40,reading:20,writing:60,speaking:15,vhs:10,summary:15}:fullRead?{vocabulary:25,listening:40,reading:65,writing:10,speaking:15,vhs:10,summary:15}:{vocabulary:30,listening:55,reading:25,writing:20,speaking:20,vhs:15,summary:15};
 if(fullRead||fullWrite){minutes.vocabulary+=10;minutes.vhs-=5;minutes.speaking-=5;}
 else {const extra=day<=7?15:day<=14?10:5;minutes.vocabulary+=extra;minutes.vhs-=5;if(extra>=10)minutes.listening-=5;if(extra>=15)minutes.reading-=5;}
 const hardest=state.study.reflections[addDays(date,-1)]?.hardest;
 if(hardest&&Object.hasOwn(minutes,hardest)&&!fullRead&&!fullWrite&&!exam){const donors=['vhs','writing','reading','speaking'].filter(key=>key!==hardest);let moved=0;for(const key of donors){const take=Math.min(3,Math.max(0,minutes[key]-10));minutes[key]-=take;moved+=take;}minutes[hardest]+=moved;if(moved)reasons.push('你希望重点加强'+({listening:'听力',vocabulary:'词汇',reading:'阅读',writing:'写作',speaking:'口语'}[hardest]||hardest)+'，明日为它增加'+moved+'分钟。');}
 allocateVhs(minutes,{fullRead,fullWrite,exam:Boolean(exam)});
 const base=Object.values(minutes).reduce((a,b)=>a+b,0);let sum=0;Object.keys(minutes).forEach((key,index,keys)=>{minutes[key]=index===keys.length-1?budget-sum:Math.floor(minutes[key]*budget/base);sum+=minutes[key];});
 if(budget<180)newTarget=Math.floor(newIds.length*budget/180);
 if(errors.length)reasons.push('保留 '+Math.min(errors.length,6)+' 项未解决错误，下一次先复习再加新内容。');
 if(!reasons.length)reasons.push('暂按每天3小时的基础量安排，积累首答结果后再调整。');
 return {date,day,phase,budgetMinutes:budget,minutes,createdAt:Date.now(),updatedAt:Date.now(),
 vocabulary:{policyVersion:2,newIds:newIds.slice(0,newTarget),reviewIds,newTarget:Math.min(newTarget,newIds.length),reviewTarget:reviewIds.length},
 listening:{newIds:exam?[]:drillIds.slice(0,Math.max(1,Math.floor(count*Math.min(budget,180)/180))),reviewIds:exam?[]:listeningReview,examId:exam?.id||null,description:exam?'完整四部分、30题听力':'新段落精听＋旧错题回听'},
 reading:{kind:fullRead?'full':'review',setId:readingSet?.id||null,reviewIds:errors.filter(item=>item.kind==='reading').slice(0,5).map(item=>item.id)},vhs:{...vhsProgress(state).next,units:vhsProgress(state).next.kind==='lesson'?.5:0,policyVersion:1},
 writing:{taskIds:writingIds,mode:fullWrite?'full':writingErrors.length?'revision':'single'},speaking:{topicIds:nextTopic?[nextTopic.id]:[],mode:speakingWeak?'revision':'practice'},
 reviewMistakeIds:errors.slice(0,6).map(item=>item.id),reasons,accepted:false,targetNote:'21天是冲刺周期；任务完成率不等于已达到B1。'};
}
function upgradeVocabularyPlan(state,plan,data){
 if(plan.vocabulary?.policyVersion===2||plan.date<dayOf())return false;
 const proposed=buildPlan(state,plan.date,data,{budgetMinutes:plan.budgetMinutes});
 // Preserve the rest of the accepted day, all completed work and the original question assignments.
 plan.vocabulary=proposed.vocabulary;plan.minutes=proposed.minutes;plan.updatedAt=Date.now();
 plan.reasons=unique([...(plan.reasons||[]),'根据你的反馈提高第一周词汇量，后两周逐步增加旧词复习；已学记录保留。']);return true;
}
function upgradeReadingPlan(state,plan,data){
 if(plan.readingGuidanceVersion===2||plan.date<dayOf())return false;
 const current=data.reading.sets.find(s=>s.id===plan.reading.setId);
 const inProgress=current&&state.reading[current.id]?.started&&!state.reading[current.id]?.submitted;
 const completedToday=summary(state,plan.date,data).reading.ids.map(id=>data.reading.sets.find(s=>s.id===id)).find(s=>s?.guided);
 if(!inProgress&&(!current?.guided||state.reading[current.id]?.submitted)){const next=completedToday||data.reading.sets.find(s=>s.guided&&!state.reading[s.id]?.submitted)||data.reading.sets.find(s=>s.guided);if(next)plan.reading.setId=next.id;}
 plan.readingGuidanceVersion=2;plan.updatedAt=Date.now();return true;
}
function upgradeVhsPlan(state,plan){if(plan.vhs?.policyVersion===1||plan.date<dayOf())return false;plan.vhs={...vhsProgress(state).next,units:vhsProgress(state).next.kind==='lesson'?.5:0,policyVersion:1};if(plan.budgetMinutes===180)allocateVhs(plan.minutes,{fullRead:plan.reading.kind==='full',fullWrite:plan.writing.mode==='full',exam:Boolean(plan.listening.examId)});plan.updatedAt=Date.now();return true;}
function overall(state,data){return {wordSeen:Object.values(state.words).filter(item=>item.reviews>0||item.lastReviewed).length,wordRemembered:Object.values(state.words).filter(item=>item.lastChoice==='remember'||(!item.error&&item.reviews)).length,wordErrors:Object.values(state.words).filter(item=>item.error).length,
 listeningDrills:Object.values(state.listening.drills).filter(item=>item.attempts?.length).length,listeningExams:Object.values(state.listening.exams).filter(item=>item.submitted).length,
 reading:Object.values(state.reading).filter(item=>item.submitted).length,writing:Object.values(state.writing).filter(item=>item.submitted).length,speaking:Object.values(state.speaking).filter(item=>item.answers?.some(Boolean)).length,
 vhsLessons:unique(state.log.filter(item=>['vhs-study','vhs-half-complete','vhs-quiz-complete'].includes(item.type)).map(item=>item.lesson)),vhs:vhsProgress(state),reflectedDays:Object.keys(state.study.reflections).length,activeDays:unique(state.log.filter(item=>item.type!=='study-time').map(item=>item.day)).length,
 openMistakes:openMistakes(state).length,readiness:{readingScores:Object.values(state.reading).filter(item=>item.submitted&&item.firstAssessmentMode!=='after-learning').map(item=>item.firstScore??item.score).filter(Number.isFinite),listeningScores:Object.values(state.listening.exams).filter(item=>item.submitted).map(item=>item.firstScore??item.score).filter(Number.isFinite),writing:'待人工反馈',speaking:'待人工反馈'}};}
// Optional per-date plan written by the tutor (data/plan-overrides.json). Unknown ids are dropped,
// omitted fields keep the rule-based value, and past days or an already applied revision are left alone.
function applyPlanOverride(state,plan,data){
 const override=data?.planOverrides?.plans?.[plan?.date];
 if(!override||typeof override!=='object'||plan.date<dayOf())return false;
 const revision=String(override.revision??JSON.stringify(override).length+':'+JSON.stringify(override).split('').reduce((n,c)=>(n*31+c.charCodeAt(0))>>>0,7));
 if(plan.override?.revision===revision)return false;
 const ignored=[],text=(value,max)=>typeof value==='string'?value.trim().slice(0,max):'';
 const pick=(ids,known,label)=>{if(!Array.isArray(ids))return null;const kept=unique(ids.filter(id=>typeof id==='string')).filter(id=>{if(known.has(id))return true;ignored.push(label+':'+id);return false;});return kept.length||!ids.length?kept:null;};
 const words=new Set([...(data.vocabulary?.entries||[]),...(state.customWords||[])].map(w=>w.id));
 const drills=new Set((data.drills?.drills||[]).map(x=>x.id)),exams=new Set((data.exams?.exams||[]).map(x=>x.id));
 const sets=new Set((data.reading?.sets||[]).map(x=>x.id)),tasks=new Set((data.writing?.tasks||[]).map(x=>x.id)),topics=new Set((data.speakingTopics||[]).map(x=>x.id));
 if(override.vocabulary&&typeof override.vocabulary==='object'){
  const started=summary(state,plan.date,data).words.newIds.filter(id=>(plan.vocabulary?.newIds||[]).includes(id));
  let newIds=pick(override.vocabulary.newIds,words,'vocabulary.newIds'),reviewIds=pick(override.vocabulary.reviewIds,words,'vocabulary.reviewIds');
  if(newIds){newIds=uniqueWordIds([...started,...newIds],state,data);plan.vocabulary.newIds=newIds;plan.vocabulary.newTarget=newIds.length;}
  if(reviewIds){const fresh=new Set(plan.vocabulary.newIds);reviewIds=uniqueWordIds(reviewIds,state,data).filter(id=>!fresh.has(id));plan.vocabulary.reviewIds=reviewIds;plan.vocabulary.reviewTarget=reviewIds.length;}
  plan.vocabulary.policyVersion=2;
 }
 if(override.listening&&typeof override.listening==='object'){
  const o=override.listening,newIds=pick(o.newIds,drills,'listening.newIds'),reviewIds=pick(o.reviewIds,drills,'listening.reviewIds');
  if(newIds)plan.listening.newIds=newIds;if(reviewIds)plan.listening.reviewIds=reviewIds;
  if(o.examId===null)plan.listening.examId=null;else if(typeof o.examId==='string'){if(exams.has(o.examId)){plan.listening.examId=o.examId;plan.listening.newIds=[];plan.listening.reviewIds=[];}else ignored.push('listening.examId:'+o.examId);}
  plan.listening.description=plan.listening.examId?'完整四部分、30题听力':'新段落精听＋旧错题回听';
 }
 if(override.reading&&typeof override.reading==='object'){
  const o=override.reading;if(['full','review'].includes(o.kind))plan.reading.kind=o.kind;
  if(typeof o.setId==='string'){if(sets.has(o.setId)){plan.reading.setId=o.setId;plan.readingGuidanceVersion=2;}else ignored.push('reading.setId:'+o.setId);}
 }
 if(override.writing&&typeof override.writing==='object'){
  const taskIds=pick(override.writing.taskIds,tasks,'writing.taskIds');if(taskIds?.length)plan.writing.taskIds=taskIds;
  if(['full','single','revision'].includes(override.writing.mode))plan.writing.mode=override.writing.mode;
 }
 if(override.speaking&&typeof override.speaking==='object'){
  const topicIds=pick(override.speaking.topicIds,topics,'speaking.topicIds');if(topicIds?.length)plan.speaking.topicIds=topicIds;
  if(['practice','revision'].includes(override.speaking.mode))plan.speaking.mode=override.speaking.mode;
 }
 if(override.minutes&&typeof override.minutes==='object'){
  for(const key of Object.keys(plan.minutes)){const value=Number(override.minutes[key]);if(override.minutes[key]!==undefined&&Number.isFinite(value)&&value>=0&&value<=300)plan.minutes[key]=Math.round(value);}
  plan.budgetMinutes=Object.values(plan.minutes).reduce((a,b)=>a+b,0);
 }
 const author=text(override.author,40)||'助教',note=text(override.note,400);
 const reasons=(Array.isArray(override.reasons)?override.reasons:[]).map(x=>text(x,240)).filter(Boolean).slice(0,6);
 plan.reasons=unique([...(plan.reasons||[]).filter(x=>!String(x).startsWith('助教安排')),...[note,...reasons].filter(Boolean).map(x=>'助教安排（'+author+'）：'+x)]);
 plan.override={revision,author,note,appliedAt:Date.now(),ignored};plan.updatedAt=Date.now();return true;
}
root.B1StudyEngine={dayOf,addDays,dayNumber,migrate,summary,objective,qualitative,importLegacyMistakes,openMistakes,buildPlan,upgradeVocabularyPlan,upgradeReadingPlan,upgradeVhsPlan,applyPlanOverride,vhsProgress,repairWordSchedules,overall};
})(globalThis);
