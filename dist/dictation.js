function createGermanDictation(root, statusElement) {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  let active = null;
  const buttons = Array.from(root.querySelectorAll('[data-dictation-target]'));
  function show(message) { statusElement.textContent = message; }
  function updateButtons() {
    buttons.forEach(button => {
      const selected = active && active.target.id === button.dataset.dictationTarget;
      button.textContent = selected ? '结束说话' : '点击说德语';
      button.setAttribute('aria-pressed', String(Boolean(selected)));
      button.disabled = Boolean(active && !selected);
    });
  }
  function write(session, text) {
    session.target.value = text.slice(0, session.target.maxLength > 0 ? session.target.maxLength : 2000);
    session.target.dispatchEvent(new Event('input', {bubbles:true}));
  }
  function finish(session, message) {
    if (active !== session) return;
    clearTimeout(session.timer);
    write(session, session.finalText);
    session.target.readOnly = session.wasReadOnly;
    active = null;
    updateButtons();
    if (message) show(message);
  }
  function cancel() {
    if (!active) return;
    const session = active;
    finish(session, '语音输入已结束，已保留识别完成的文字。');
    try {session.recognition.abort();} catch (_) {}
  }
  function toggle(targetId) {
    if (active) {
      if (active.target.id === targetId) {
        show('正在完成识别…');
        try {active.recognition.stop();} catch (_) {cancel();}
      }
      return;
    }
    const target = root.querySelector('#' + targetId);
    if (!target) return;
    if (!Recognition) {
      show('当前界面没有提供德语语音识别。可以先使用系统键盘的听写输入；需要在支持语音识别的浏览器中验证此按钮。');
      return;
    }
    const policy = document.permissionsPolicy || document.featurePolicy;
    if (policy && typeof policy.allowsFeature === 'function' && !policy.allowsFeature('microphone')) {
      show('当前嵌入界面未开放麦克风权限。可先用系统听写输入；此限制需要在支持麦克风的页面中解决。');
      return;
    }
    let recognition;
    try {recognition = new Recognition();} catch (_) {
      show('当前界面无法启动语音识别，可先使用系统听写输入。'); return;
    }
    recognition.lang = 'de-DE';
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    const prefix = target.value.trim();
    const session = {recognition, target, prefix, finalText:prefix, wasReadOnly:target.readOnly, timer:null};
    active = session;
    target.readOnly = true;
    updateButtons();
    show('正在启动德语识别，请在提示时允许麦克风。');
    session.timer = setTimeout(() => {
      if (active !== session) return;
      cancel(); show('识别启动超时。请检查当前界面的麦克风权限，或先使用系统听写输入。');
    }, 15000);
    recognition.onstart = () => {
      if (active !== session) return;
      clearTimeout(session.timer);
      session.timer = setTimeout(() => {if (active===session) {try {recognition.stop();} catch (_) {cancel();}}}, 180000);
      show('正在听德语…说完点击“结束说话”。');
    };
    recognition.onresult = event => {
      if (active !== session) return;
      const finals = [], interim = [];
      for (let i=0; i<event.results.length; i++) {
        const result = event.results[i];
        (result.isFinal ? finals : interim).push(result[0].transcript.trim());
      }
      session.finalText = [prefix, ...finals].filter(Boolean).join(' ');
      write(session, [session.finalText, ...interim].filter(Boolean).join(' '));
      show(interim.length ? '正在识别…文字仍可能调整。' : '已识别。可以继续说，或点击“结束说话”。');
    };
    recognition.onerror = event => {
      if (active !== session) return;
      const messages = {
        'not-allowed':'麦克风或语音识别权限被拒绝。请检查权限，或先使用系统听写输入。',
        'service-not-allowed':'当前界面不允许使用语音识别服务，可先使用系统听写输入。',
        'audio-capture':'没有可用麦克风，请检查设备设置。',
        'network':'语音识别服务连接失败，请稍后重试。',
        'no-speech':'这次没有识别到说话，请再试一次。',
        'language-not-supported':'当前语音服务不支持德语。'
      };
      finish(session, messages[event.error] || '语音识别未完成，请重试。');
      try {recognition.abort();} catch (_) {}
    };
    recognition.onend = () => {
      if (active !== session) return;
      finish(session, session.finalText !== prefix ? '语音已转成文字。检查识别内容后再提交。' : '没有新增识别文字，可以再试一次。');
    };
    try {recognition.start();} catch (_) {finish(session, '当前界面无法启动识别，请检查麦克风权限。');}
  }
  const handlers=buttons.map(button=>{const handler=()=>toggle(button.dataset.dictationTarget);button.addEventListener('click',handler);return [button,handler];});
  const onVisibility=()=>{if(document.hidden)cancel();};
  window.addEventListener('pagehide', cancel);
  document.addEventListener('visibilitychange',onVisibility);
  updateButtons();
  return {cancel, isActive:()=>Boolean(active), destroy:()=>{cancel();window.removeEventListener('pagehide',cancel);document.removeEventListener('visibilitychange',onVisibility);handlers.forEach(([button,handler])=>button.removeEventListener('click',handler));}};
}
