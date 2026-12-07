// merge.js — 別の端末のバックアップ（JSON）を、現在のデータに「追加」する統合インポート
// ・回答は回答IDで重複を除外（同じバックアップを二重に取り込んでも増えない）
// ・ピック／評価項目は ID → 名前（材質名／評価語の組）の順で対応づける
// ・SD法の段階数（5/7）が違うプロジェクト同士は統合しない
(function(App){
  App.Merge = {};

  function projectData(id){
    if(id === App.state.currentProjectId){
      return {config: App.state.config, items: App.state.items, picks: App.state.picks, responses: App.state.responses};
    }
    return {
      config: App.storage.get(App.pkey(id,'config'), {}),
      items: App.storage.get(App.pkey(id,'items'), []),
      picks: App.storage.get(App.pkey(id,'picks'), []),
      responses: App.storage.get(App.pkey(id,'responses'), [])
    };
  }

  function plan(fp, targetId){
    const t = projectData(targetId);
    const res = {add: [], dup: 0, bad: 0, subjDup: 0, blocked: ''};
    const fs = fp.config && fp.config.scale, ts = t.config && t.config.scale;
    if(fs && ts && fs !== ts){
      res.blocked = 'SD法の段階数が異なります（取り込み元 ' + fs + '段階 / 統合先 ' + ts + '段階）。統合できません。';
      return res;
    }
    const pickMap = {}, itemMap = {};
    fp.picks.forEach(p => {
      const m = t.picks.find(x => x.id === p.id) || t.picks.find(x => x.actualName === p.actualName);
      if(m) pickMap[p.id] = m.id;
    });
    fp.items.forEach(it => {
      const m = t.items.find(x => x.id === it.id) || t.items.find(x => x.left === it.left && x.right === it.right);
      if(m) itemMap[it.id] = m.id;
    });
    const ids = new Set(t.responses.map(r => r.id));
    const keys = new Set(t.responses.map(r => r.subjectId + '|' + r.role));
    fp.responses.forEach(r => {
      if(ids.has(r.id)){ res.dup++; return; }
      const answers = [];
      let ok = true;
      (r.answers || []).forEach(a => {
        const pi = pickMap[a.pickId], ii = itemMap[a.itemId];
        if(!pi || !ii){ ok = false; return; }
        answers.push({itemId: ii, pickId: pi, value: a.value});
      });
      if(!ok){ res.bad++; return; }
      const pc = {};
      Object.keys(r.pickComments || {}).forEach(k => { if(pickMap[k]) pc[pickMap[k]] = r.pickComments[k]; });
      if(keys.has(r.subjectId + '|' + r.role)) res.subjDup++;
      res.add.push(Object.assign({}, r, {answers: answers, pickComments: pc}));
    });
    return res;
  }

  App.Merge.handleFile = function(input){
    const file = input.files && input.files[0];
    if(!file) return;
    const reader = new FileReader();
    reader.onload = function(e){
      try{
        const payload = JSON.parse(e.target.result);
        const data = (payload && payload.data) ? payload.data : payload;
        const list = Array.isArray(data.projects) ? data.projects : [];
        if(list.length === 0) throw new Error('no projects');
        const projects = list.map(p => {
          const fp = {
            id: p.id, name: p.name,
            config: data[App.pkey(p.id,'config')] || {},
            items: data[App.pkey(p.id,'items')] || [],
            picks: data[App.pkey(p.id,'picks')] || [],
            responses: data[App.pkey(p.id,'responses')] || []
          };
          const same = App.state.projects.find(x => x.id === p.id) || App.state.projects.find(x => x.name === p.name);
          fp.targetId = same ? same.id : '__new__';
          return fp;
        });
        App.state.mergePending = {fileName: file.name, projects: projects, templates: Array.isArray(data.templates) ? data.templates : []};
        App.render();
      }catch(err){
        console.error(err);
        App.toast('読み込みに失敗しました（バックアップファイルではありません）');
      }
    };
    reader.readAsText(file);
  };

  App.Merge.setTarget = function(idx, value){
    App.state.mergePending.projects[idx].targetId = value;
    App.render();
  };
  App.Merge.cancel = function(){ App.state.mergePending = null; App.render(); };

  App.Merge.renderPanel = function(){
    const m = App.state.mergePending;
    if(!m){
      return `
        <span class="lbl-sm field-label">別の端末のバックアップを統合する（現在のデータは消えません）</span>
        <input type="file" accept=".json" onchange="App.Merge.handleFile(this)">`;
    }
    const rows = m.projects.map((fp, i) => {
      const opts = ['<option value="__skip__"' + (fp.targetId==='__skip__'?' selected':'') + '>統合しない</option>',
        '<option value="__new__"' + (fp.targetId==='__new__'?' selected':'') + '>新規プロジェクトとして追加</option>']
        .concat(App.state.projects.map(p => '<option value="' + p.id + '"' + (fp.targetId===p.id?' selected':'') + '>' + App.esc(p.name) + ' に統合</option>')).join('');
      let summary = '';
      if(fp.targetId === '__new__'){
        summary = '回答 ' + fp.responses.length + ' 件を、設定ごと新しいプロジェクトとして追加します（音源は含まれません）。';
      }else if(fp.targetId !== '__skip__'){
        const pl = plan(fp, fp.targetId);
        summary = pl.blocked
          ? '<span class="confirm-text">' + App.esc(pl.blocked) + '</span>'
          : '追加 <b>' + pl.add.length + '</b> 件 ／ 取り込み済みで除外 ' + pl.dup + ' 件 ／ ピック・評価語が対応せず除外 ' + pl.bad + ' 件'
            + (pl.subjDup ? '<div class="notice-warn">同じ被験者番号・立場の回答が ' + pl.subjDup + ' 件あります。別端末で番号が重複していないか確認してください（このまま追加すると別の回答として両方残ります）。</div>' : '');
      }
      return `<div class="row-item" style="display:block">
        <div style="font-weight:700;margin-bottom:8px">${App.esc(fp.name)} <span class="small-dim">（回答 ${fp.responses.length} 件）</span></div>
        <select aria-label="統合先" onchange="App.Merge.setTarget(${i}, this.value)">${opts}</select>
        <div class="small-dim" style="margin-top:8px;line-height:1.7">${summary}</div></div>`;
    }).join('');
    return `
      <div class="small-dim" style="margin-bottom:10px">読み込んだファイル：${App.esc(m.fileName)}</div>
      ${rows}
      <div class="matrix-actions"><button class="btn" onclick="App.Merge.cancel()">キャンセル</button><button class="btn btn-primary" onclick="App.Merge.execute()">統合を実行</button></div>`;
  };

  App.Merge.execute = function(){
    const m = App.state.mergePending;
    if(!m) return;
    let added = 0, projectsMade = 0;
    m.projects.forEach(fp => {
      if(fp.targetId === '__skip__') return;
      if(fp.targetId === '__new__'){
        const id = App.genId('proj');
        App.state.projects.push({id: id, name: fp.name + '（統合）', createdAt: new Date().toISOString()});
        App.storage.set('projects', App.state.projects);
        App.storage.set(App.pkey(id,'config'), fp.config);
        App.storage.set(App.pkey(id,'items'), fp.items);
        App.storage.set(App.pkey(id,'picks'), fp.picks.map(p => Object.assign({}, p, {audios: []})));
        App.storage.set(App.pkey(id,'responses'), fp.responses);
        added += fp.responses.length; projectsMade++;
        return;
      }
      const pl = plan(fp, fp.targetId);
      if(pl.blocked || pl.add.length === 0) return;
      if(fp.targetId === App.state.currentProjectId){
        pl.add.forEach(r => App.state.responses.push(r));
        App.storage.set(App.pkey(fp.targetId,'responses'), App.state.responses);
      }else{
        const cur = App.storage.get(App.pkey(fp.targetId,'responses'), []);
        App.storage.set(App.pkey(fp.targetId,'responses'), cur.concat(pl.add));
      }
      added += pl.add.length;
    });
    (m.templates || []).forEach(t => {
      if(!App.state.templates.some(x => x.id === t.id || x.name === t.name)) App.state.templates.push(t);
    });
    App.storage.set('templates', App.state.templates);
    App.state.mergePending = null;
    App.toast('回答 ' + added + ' 件を統合しました' + (projectsMade ? '（新規プロジェクト ' + projectsMade + ' 件）' : ''));
    App.render();
  };

})(window.App);
