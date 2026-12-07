// audio.js — ピックに紐づく音源ファイルの保存（IndexedDB。容量の大きい音声を扱うため localStorage は使わない）
(function(App){
  App.Audio = {};
  let dbPromise = null;

  function openDB(){
    if(dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if(!window.indexedDB){ reject(new Error('IndexedDB not supported')); return; }
      const req = indexedDB.open('sd_audio_store', 1);
      req.onupgradeneeded = function(e){
        const db = e.target.result;
        if(!db.objectStoreNames.contains('audio')) db.createObjectStore('audio');
      };
      req.onsuccess = function(e){ resolve(e.target.result); };
      req.onerror = function(e){ reject(e); };
    });
    return dbPromise;
  }

  // audioId が 'legacy' のものは、旧バージョン（1ピック1音源）で保存されたデータ用のキー
  App.Audio.key = function(projectId, pickId, audioId){
    if(!audioId || audioId === 'legacy') return projectId + '::' + pickId;
    return projectId + '::' + pickId + '::' + audioId;
  };

  App.Audio.put = function(key, blob){
    return openDB().then(db => new Promise((resolve, reject) => {
      const tx = db.transaction('audio', 'readwrite');
      tx.objectStore('audio').put(blob, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = (e) => reject(e);
    }));
  };

  App.Audio.get = function(key){
    return openDB().then(db => new Promise((resolve, reject) => {
      const tx = db.transaction('audio', 'readonly');
      const req = tx.objectStore('audio').get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = (e) => reject(e);
    }));
  };

  App.Audio.delete = function(key){
    return openDB().then(db => new Promise((resolve, reject) => {
      const tx = db.transaction('audio', 'readwrite');
      tx.objectStore('audio').delete(key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = (e) => reject(e);
    }));
  };

  // ---- 再生プレーヤー ----
  // <audio> 本体は #audioPool に常駐させ、画面を再描画しても再生が途切れないようにする。
  // 画面側には再生/停止・最初に戻す・シークバーの見た目（.ap）だけを描画する。
  const pool = {};
  const ICON_PLAY = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor"/></svg>';
  const ICON_PAUSE = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M7 5h4v14H7zM13 5h4v14h-4z" fill="currentColor"/></svg>';
  const ICON_RESTART = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 5h2.5v14H6zM10 12l9 7V5z" fill="currentColor"/></svg>';

  function fmt(t){
    if(!isFinite(t) || t < 0) t = 0;
    return Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
  }
  function poolContainer(){
    let c = document.getElementById('audioPool');
    if(!c){
      c = document.createElement('div');
      c.id = 'audioPool';
      c.style.display = 'none';
      document.body.appendChild(c);
    }
    return c;
  }

  App.Audio.keyOf = function(ap){
    return App.Audio.key(App.state.currentProjectId, ap.getAttribute('data-pick'), ap.getAttribute('data-audio'));
  };

  App.Audio.getEl = function(key){
    if(pool[key]) return pool[key];
    const el = document.createElement('audio');
    el.preload = 'auto';
    el.addEventListener('play', function(){
      // 別の音源を再生したら、それまで鳴っていた音源は止める
      Object.keys(pool).forEach(function(k){ if(pool[k] !== el && !pool[k].paused) pool[k].pause(); });
      App.Audio.refreshUI();
    });
    ['pause','ended','timeupdate','loadedmetadata','durationchange','seeked'].forEach(function(ev){
      el.addEventListener(ev, App.Audio.refreshUI);
    });
    poolContainer().appendChild(el);
    pool[key] = el;
    return el;
  };

  App.Audio.playerHTML = function(pickId, audioId){
    return '<div class="ap" data-pick="' + pickId + '" data-audio="' + audioId + '">'
      + '<button type="button" class="ap-btn ap-play" aria-label="再生" onclick="App.Audio.toggle(this)">' + ICON_PLAY + '</button>'
      + '<button type="button" class="ap-btn ap-restart" aria-label="最初に戻す" title="最初に戻す" onclick="App.Audio.restart(this)">' + ICON_RESTART + '</button>'
      + '<input type="range" class="ap-seek" min="0" max="0" step="any" value="0" aria-label="再生位置" oninput="App.Audio.seek(this)" disabled>'
      + '<span class="ap-time">0:00 / 0:00</span></div>';
  };

  function elOf(node){
    const ap = node.closest('.ap');
    return ap ? pool[App.Audio.keyOf(ap)] : null;
  }
  App.Audio.toggle = function(btn){
    const el = elOf(btn);
    if(!el || !el.getAttribute('src')) return;
    if(el.paused){ el.play().catch(function(e){ console.error(e); }); } else { el.pause(); }
  };
  App.Audio.restart = function(btn){
    const el = elOf(btn);
    if(!el || !el.getAttribute('src')) return;
    el.currentTime = 0;
    App.Audio.refreshUI();
  };
  App.Audio.seek = function(input){
    const el = elOf(input);
    if(!el) return;
    el.currentTime = parseFloat(input.value) || 0;
  };

  App.Audio.refreshUI = function(){
    document.querySelectorAll('.ap').forEach(function(ap){
      const el = pool[App.Audio.keyOf(ap)];
      if(el && el.__error){
        if(!ap.classList.contains('ap-err')){
          ap.classList.add('ap-err');
          ap.innerHTML = '<span class="audio-error">⚠ ' + el.__error + '</span>';
        }
        return;
      }
      const btn = ap.querySelector('.ap-play');
      const seek = ap.querySelector('.ap-seek');
      const time = ap.querySelector('.ap-time');
      if(!btn || !seek || !time) return;
      const playing = !!el && !el.paused;
      btn.innerHTML = playing ? ICON_PAUSE : ICON_PLAY;
      btn.setAttribute('aria-label', playing ? '一時停止' : '再生');
      const dur = (el && isFinite(el.duration)) ? el.duration : 0;
      const cur = el ? el.currentTime : 0;
      seek.max = dur;
      seek.disabled = !dur;
      if(document.activeElement !== seek) seek.value = cur;
      time.textContent = fmt(cur) + ' / ' + fmt(dur);
    });
  };

  // 画面上にプレーヤーが無くなった音源は止める（ピックを移動したときなど）
  App.Audio.pauseOrphans = function(){
    const shown = {};
    document.querySelectorAll('.ap').forEach(function(ap){ shown[App.Audio.keyOf(ap)] = true; });
    Object.keys(pool).forEach(function(k){ if(!shown[k] && !pool[k].paused) pool[k].pause(); });
  };

  App.Audio.release = function(key){
    const el = pool[key];
    if(el){ el.pause(); el.removeAttribute('src'); el.load(); el.remove(); delete pool[key]; }
    if(App.state && App.state.audioUrls) delete App.state.audioUrls[key];
  };

})(window.App);
