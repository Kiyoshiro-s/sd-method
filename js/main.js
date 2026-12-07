// main.js — 起動処理と画面の出し分け（エントリーポイント）
(function(App){

  App.render = function(){
    const root = document.getElementById('root');
    if(!root) return;
    if(App.state.loading){
      root.innerHTML = '<div class="spectrum"></div><p class="small-dim" style="padding:24px;">読み込み中...</p>';
      return;
    }
    let html = '';
    switch(App.state.screen){
      case 'home': html = App.Survey.renderHome(); break;
      case 'instructions': html = App.Survey.renderInstructions(); break;
      case 'survey': html = App.Survey.renderSurvey(); break;
      case 'freeText': html = App.Survey.renderFreeText(); break;
      case 'thanks': html = App.Survey.renderThanks(); break;
      case 'admin': html = App.Admin.render(); break;
      case 'report': html = App.Report.render(); break;
      default: html = App.Survey.renderHome();
    }
    root.innerHTML = `<div id="rootInner">${html}</div>`;
    App.hydrateAudio();
  };

  App.hydrateAudio = function(){
    document.querySelectorAll('.ap').forEach(function(ap){
      const key = App.Audio.keyOf(ap);
      const el = App.Audio.getEl(key);
      if(el.getAttribute('src') || el.__loading || el.__error) return;
      if(App.state.audioUrls[key]){ el.src = App.state.audioUrls[key]; return; }
      if(!window.indexedDB){
        el.__error = 'このブラウザ環境では音源機能が使えません（IndexedDB非対応）。';
        return;
      }
      el.__loading = true;
      App.Audio.get(key).then(function(blob){
        el.__loading = false;
        if(!blob){
          el.__error = '音源データが見つかりません。管理画面で再アップロードしてください。';
        }else{
          const url = URL.createObjectURL(blob);
          App.state.audioUrls[key] = url;
          el.src = url;
        }
        App.Audio.refreshUI();
      }).catch(function(e){
        console.error('audio load failed', e);
        el.__loading = false;
        el.__error = '音源を読み込めませんでした。index.html を直接開いている場合は、簡易サーバー経由で開いてください（同梱のREADME参照）。';
        App.Audio.refreshUI();
      });
    });
    App.Audio.pauseOrphans();
    App.Audio.refreshUI();
  };

  App.boot = function(){
    App.State.ensureBootstrap();
    App.State.loadProject(App.state.currentProjectId);
    App.Survey.checkInProgress();
    App.state.loading = false;
    App.render();
  };

  if(document.readyState === 'loading'){
    document.addEventListener('DOMContentLoaded', App.boot);
  }else{
    App.boot();
  }

})(window.App);
