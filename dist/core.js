(function(root){
  const normalize=value=>String(value||'').trim().toLocaleLowerCase('de-DE');
  function wordKey(word){return normalize(word.word)+'|'+normalize(word.forms||'').split('→')[0].replace(/\s+/gu,' ').trim();}
  function uniqueWords(words){const seen=new Set();return words.filter(word=>{const key=wordKey(word);if(seen.has(key))return false;seen.add(key);return true;});}
  function gradeReading(answers,key){
    let correct=0,answered=0;
    const items=Array.from({length:30},(_,i)=>{const number=i+1;const answer=answers[number]||'';const expected=key[number];if(answer)answered++;const right=Boolean(expected)&&normalize(answer)===normalize(expected);if(right)correct++;return {number,answer,expected,right};});
    return {correct,answered,score:Math.round(correct*100/30),items};
  }
  function originalBankDone(items,records){return items.filter(item=>item.origin!=='simulated').every(item=>Boolean(records[item.id]?.submitted));}
  function reviewWord(previous,choice,now=Date.now()){
    const record={...(previous||{}),reviews:(previous?.reviews||0)+1,lastReviewed:now,updatedAt:now,lastChoice:choice};
    if(choice==='again'){record.error=true;record.streak=0;record.level=0;record.due=now+10*60*1000;}
    if(choice==='remember'){record.streak=(record.streak||0)+1;const sameDay=previous?.lastChoice==='remember'&&new Date(previous.lastReviewed).toLocaleDateString('sv-SE')===new Date(now).toLocaleDateString('sv-SE');record.level=sameDay?Math.max(1,record.level||1):Math.min(5,(record.level||0)+1);record.due=now+[1,3,7,14,30][record.level-1]*86400000;if(record.streak>=2)record.error=false;}
    return record;
  }
  function wordCount(text){return String(text||'').trim().split(/\s+/u).filter(Boolean).length;}
  function readingOptions(part){if(part===1)return ['Richtig','Falsch'];if(part===3)return ['a','b','c','d','e','f','g','h','i','j','0'];if(part===4)return ['Ja','Nein'];return ['a','b','c'];}
  root.B1Core={normalize,wordKey,uniqueWords,gradeReading,originalBankDone,reviewWord,wordCount,readingOptions};
})(globalThis);
