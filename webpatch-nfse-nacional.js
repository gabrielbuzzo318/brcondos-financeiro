(function(){
  window.brcondosNationalMode=true;
  // Emissões novas: Sefin Nacional. Documentos GISS: somente consulta histórica.
  const apiRoot='/api/nfse/nacional';
  const locked=new Set(['emitida_nfse','cancelada_nfse']);
  const rowById=id=>id&&typeof id==='object'?(nfse||[]).find(x=>x===id):(nfse||[]).find(x=>String(x.id)===String(id));
  const rowForTr=tr=>{
    const rps=tr.cells[0]?.querySelector('b')?.textContent?.trim();
    const matches=(nfse||[]).filter(x=>String(x.id)===String(tr.dataset.id)&&String(x.competence||'')===tr.dataset.comp&&String(x.rpsNumber||'-')===rps);
    return matches.length===1?matches[0]:null;
  };
  const keyOf=value=>String(value||'').trim().replace(/^NFS(?=[A-Z0-9]{50}$)/i,'').toUpperCase();
  const validKey=value=>/^[A-Z0-9]{50}$/.test(keyOf(value));
  const legacy=x=>!!((String(x?.competence||'')&&String(x.competence)<='2026-10')||x?.gissOrigin||x?.gissProtocol||x?.gissInternalId||(locked.has(x?.status)&&!x?.nationalKey));
  const isDecember=row=>String(row?.competence||'')==='2026-12';
  const originalCanEmit=nfseCanEmit;
  const originalServiceDate=nfseServiceDate;
  nfseServiceDate=function(comp,row){
    if(comp!=='2026-12')return originalServiceDate(comp,row);
    const explicit=row?.serviceDate||nfseSetting(comp).serviceDate;
    return explicit||(today().slice(0,7)===comp?today():nfseLastDay(comp));
  };
  function nationalPayload(row){
    const client=clients.find(x=>String(x.id)===String(row.clientId))||findClientByLooseName(row.client);
    const date=nfseServiceDate(row.competence,row);
    if(!/^2026-12-\d{2}$/.test(date)||date>today())throw new Error('Defina uma data de competência válida em dezembro/2026, não futura.');
    const value=Number(row.value||0);
    if(!Number.isFinite(value)||value<=0)throw new Error('Valor da NFS-e inválido.');
    if(!/^\d{1,15}$/.test(String(row.rpsNumber||'')))throw new Error('Número de DPS inválido.');
    return {numeroRps:String(row.rpsNumber),competencia:date,dataEmissao:today(),valor:value,aliquotaPct:0,
      discriminacao:row.description||'Honorários Administrativos',tomador:nfseTomadorFromClient(client)};
  }
  nfseCanEmit=function(row){
    if(legacy(row)||locked.has(row?.status))return originalCanEmit(row);
    if(!isDecember(row))return 'Emissão automática somente para dezembro/2026; preservar notas anteriores.';
    if(row.status!=='rascunho'&&!(row.status==='erro_nfse'&&row.nationalIdDps&&!row.nationalKey))return 'Consulte a DPS antes de reenviar.';
    try{nationalPayload(row);return '';}catch(e){return e.message;}
  };
  const errText=data=>{
    const list=Array.isArray(data?.erros)?data.erros:[];
    return [data?.error,data?.mensagem,...list.map(x=>[x.codigo,x.mensagem,x.correcao].filter(Boolean).join(' - '))].filter(Boolean).join('\n')||'Retorno não conclusivo';
  };
  async function api(path,method='GET',payload){
    const r=await fetch(apiRoot+path,{method,cache:'no-store',
      headers:payload?{'Content-Type':'application/json'}:{},
      ...(payload?{body:JSON.stringify(payload)}:{})});
    const d=await r.json().catch(()=>({}));
    if(!r.ok){const e=new Error(errText(d)+(d.details?'\n'+JSON.stringify(d.details):''));e.status=r.status;e.details=d.details;throw e;}
    return d;
  }
  async function readiness(){
    const h=await api('/health');
    if(!h.ready)throw new Error('Portal Nacional ainda bloqueado para emissão.\n'+
      (h.blockingMessage||'')+(h.missing?.length?'\nPendências: '+h.missing.join(', '):''));
    return h;
  }
  function guard(row){
    if(!row||legacy(row)||locked.has(row.status))throw new Error('Nota do histórico GISS ou já emitida.');
    if(!isDecember(row))throw new Error('Emissão automática somente para dezembro/2026. Novembro já possui notas manuais a conciliar.');
    if(row.status!=='rascunho'&&!(row.status==='erro_nfse'&&row.nationalIdDps&&!row.nationalKey))throw new Error('Esta DPS exige consulta antes de qualquer reenvio.');
    const reason=nfseCanEmit(row);
    if(reason)throw new Error(reason);
    return nationalPayload(row);
  }
  async function persistNational(){
    saveData('nfse',nfse);
    if(typeof window.brcondosFlushSharedState!=='function')throw new Error('Sincronização fiscal indisponível.');
    const result=await window.brcondosFlushSharedState();
    if(!result?.ok||!result.updated_at)throw new Error('A base compartilhada não confirmou a gravação.');
  }
  async function emit(row){
    const input=guard(row);
    let preview;
    try{preview=await api('/preview','POST',input);}catch(e){
      return {ok:false,ambiguous:false,halt:true,message:'Prévia rejeitada: '+e.message};
    }
    row.nationalIdDps=preview.idDps;row.status='enviando_nfse';row.lastError='';
    try{await persistNational();}catch(e){
      row.lastError='DPS NÃO transmitida: falha ao gravar a base. Consulte antes de retomar. '+e.message;
      return {ok:false,ambiguous:true,halt:true,message:row.lastError};
    }
    let halt=false;
    try{
      const d=await api('/emitir','POST',input);
      row.nationalIdDps=d.idDps||row.nationalIdDps;
      if(d.sucesso&&d.chaveAcesso){
        row.status='emitida_nfse';row.nationalKey=d.chaveAcesso;
        row.nationalXml=d.xml||'';row.nfseNumber=d.numero||row.nfseNumber||'';
        row.lastError='';
      }else if(d.precisaConferir||d.jaExistente){
        row.status='enviando_nfse';row.nationalKey=d.chaveAcesso||'';
        row.lastError='REVISAR: '+errText(d);
      }else{
        row.status='erro_nfse';row.lastError=errText(d);
      }
    }catch(e){
      if(e.status===401){row.status='rascunho';row.lastError='Confirme novamente sua senha antes da emissão.';halt=true;}
      else if(e.details?.preflightOnly===true&&e.details.idDps===row.nationalIdDps){
        row.status='erro_nfse';row.lastError='Nenhum envio realizado: '+e.message;halt=true;
      }else{row.status='enviando_nfse';row.lastError='REVISAR ANTES DE REENVIAR: '+e.message;}
    }
    try{await persistNational();}catch(e){
      // A situação fiscal local não é apagada. Suspender lote para não perder chaves nem reenviar.
      return {ok:false,ambiguous:true,halt:true,message:'Falha ao gravar retorno fiscal da DPS '+row.rpsNumber+'. Consulte antes de retomar. '+e.message};
    }
    return {ok:row.status==='emitida_nfse',ambiguous:row.status==='enviando_nfse',halt,message:row.lastError};
  }
  // Consulta exclusivamente GET de cada identidade nacional. Prévia não transmite DPS.
  window.reconcileNationalPending=async function(){
    const candidates=(nfse||[]).filter(x=>isDecember(x)&&!legacy(x)&&!locked.has(x.status));
    if(!candidates.length)return alert('Não há pendências nacionais em dezembro.');
    openModal('Consultar pendências nacionais',
      '<div class="notice">Consulta sem emissão de novas notas. Nenhuma DPS será transmitida.</div>'+
      '<div id="nac-reconcile-progress">Consultando...</div><pre id="nac-reconcile-log" style="white-space:pre-wrap;max-height:45vh;overflow:auto"></pre>');
    let found=0,absent=0,unknown=0,done=0;const messages=[];
    const byTag=(node,name)=>node?.getElementsByTagNameNS('*',name)?.[0];
    const val=(node,name)=>String(byTag(node,name)?.textContent||'').trim();
    for(const row of candidates){
      try{
        const input=nationalPayload(row);
        const id=row.nationalIdDps||(await api('/preview','POST',input)).idDps;
        const prior=await api('/dps/'+encodeURIComponent(id));
        if(prior.found===false&&prior.httpStatus===404&&prior.codigo==='E2404'){
          absent++;messages.push('Não localizada — DPS '+row.rpsNumber+' '+row.client);
        }else{
          const key=keyOf(prior.chaveAcesso||row.nationalKey);
          if(!validKey(key))throw new Error('Retorno sem chave nacional válida.');
          const doc=await api('/nfse/'+encodeURIComponent(key));
          if(!doc.xml||!doc.numero||keyOf(doc.chaveAcesso)!==key)throw new Error('XML/chave/número não confirmados.');
          const parsed=new DOMParser().parseFromString(doc.xml,'application/xml');
          const dps=byTag(parsed,'infDPS'),toma=byTag(dps,'toma');
          const tomador=val(toma,'CNPJ')||val(toma,'CPF');
          const client=clients.find(x=>String(x.id)===String(row.clientId))||findClientByLooseName(row.client);
          const clientDoc=String(client?.doc||'').replace(/\D/g,'');
          if(!dps||String(dps.getAttribute('Id')).replace(/^DPS/,'')!==String(id).replace(/^DPS/,'')||
             Number(val(dps,'nDPS'))!==Number(row.rpsNumber)||val(dps,'dCompet')!==input.competencia||
             Number(val(dps,'vServ'))!==Number(row.value)||!clientDoc||tomador!==clientDoc){
            throw new Error('DPS, competência, valor ou tomador divergente; revisão necessária.');
          }
          row.nationalIdDps=id;row.nationalKey=key;row.nationalXml=doc.xml;row.nfseNumber=String(doc.numero);row.status='emitida_nfse';row.lastError='';
          await persistNational();found++;messages.push('Confirmada — NF '+row.nfseNumber+' '+row.client);
        }
      }catch(e){unknown++;messages.push('Verificar — DPS '+row.rpsNumber+' '+row.client+': '+String(e.message).slice(0,250));}
      done++;
      const p=document.getElementById('nac-reconcile-progress'),log=document.getElementById('nac-reconcile-log');
      if(p)p.textContent=done+' de '+candidates.length+' • recuperadas '+found+' • não localizadas '+absent+' • revisar '+unknown;
      if(log)log.textContent=messages.join('\n');
    }
    renderAll();
    const p=document.getElementById('nac-reconcile-progress');if(p)p.textContent='Consulta concluída: '+found+' recuperadas, '+absent+' não localizadas, '+unknown+' a revisar.';
    const log=document.getElementById('nac-reconcile-log');if(log)log.textContent=messages.join('\n');
  };
  window.testNationalConnection=async function(){
    try{
      const h=await api('/health');
      let t={};
      if(h.certificadoEncontrado)try{t=await api('/test');}catch(e){t.error=e.message;}
      const labels={
        NFSE_NACIONAL_CTRIBNAC:'Código de Tributação Nacional (cTribNac)',
        NFSE_NACIONAL_OP_SIMP_NAC:'Situação no Simples Nacional (opSimpNac)',
        NFSE_NACIONAL_REG_AP_TRIB_SN:'Regime de apuração do Simples (regApTribSN)'
      };
      const pending=(h.missing||[]).map(k=>labels[k]||k);
      const describe=(v)=>{
        if(!v)return 'não realizado';
        if(v.connected)return 'conexão OK (HTTP '+v.httpStatus+')';
        if(v.reachable)return 'servidor acessível (HTTP '+v.httpStatus+')'+(v.detail?' — '+v.detail:'');
        return 'sem resposta'+(v.code?' ['+v.code+']':'')+(v.error?' — '+v.error:'');
      };
      alert(
        'PORTAL NACIONAL — DIAGNÓSTICO SEM EMISSÃO\n\n'+
        'Ambiente: '+String(h.environment||'').toUpperCase()+'\n'+
        'Certificado A1: '+(h.certificadoEncontrado?'arquivo localizado':'ausente')+'\n'+
        'SEFIN (API das notas): '+describe(t.sefin)+'\n'+
        'SEFIN produção 1.01: '+describe(t.sefinProbes?.producaoV1)+'\n'+
        'SEFIN produção 1.02: '+describe(t.sefinProbes?.producaoV2)+'\n'+
        'ADN (parâmetros municipais): '+describe(t.parametros)+'\n'+
        'Consulta DPS: '+(t.dpsProbe?.valid?'OK (HTTP '+t.dpsProbe.httpStatus+')':t.dpsProbe?.error||'não realizada')+'\n'+
        'Emissão: '+(h.ready?'habilitada':'BLOQUEADA até homologação')+
        (pending.length?'\n\nParâmetros pendentes:\n'+pending.join('\n'):'\nParâmetros fiscais básicos: preenchidos')+
        (t.error?'\n\nErro do teste: '+t.error:'')+
        '\n\nEste diagnóstico NÃO transmite DPS nem emite NFS-e.'
      );
    }catch(e){alert('Falha ao testar Portal Nacional:\n'+e.message);}
  };
  window.previewNfseXml=async function(id){
    const row=rowById(id);if(!row)return;
    if(legacy(row))return alert('NFS-e histórica da GISS. Nenhum XML nacional será produzido.');
    try{
      const d=await api('/preview','POST',nationalPayload(row));
      openModal('Prévia DPS nacional • '+row.rpsNumber,
        '<div class="notice"><b>Não transmitida.</b> DPS assinada digitalmente: '+esc(d.idDps)+'</div>'+
        '<div class="field"><textarea readonly rows="19" style="width:100%;font:11px monospace">'+esc(d.xml||'')+'</textarea></div>'+
        '<button class="btn primary" onclick="closeModal()">Fechar</button>');
    }catch(e){alert('Prévia DPS não gerada:\n'+e.message);}
  };
  async function authorizeNationalEmission(){
    // Reautenticação do usuário antes de qualquer transmissão fiscal.
    const password=window.prompt('Confirme sua senha de login para emitir NFS-e no Portal Nacional:');
    if(password===null||password==='')return false;
    const r=await fetch('/api/auth/verify-nfse-password',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({password})
    });
    const d=await r.json().catch(()=>({}));
    if(!r.ok)throw new Error(d.error||'Não foi possível validar a senha.');
    return true;
  }
  window.emitNfseOne=async function(id){
    const row=rowById(id);if(!row)return;
    try{
      await readiness();guard(row);
      if(!confirm('EMITIR PELO PORTAL NACIONAL?\n\nCliente: '+row.client+
        '\nValor: '+money(row.value)+'\nDPS: '+row.rpsNumber+
        '\n\nO sistema transmitirá apenas uma vez. Confirmar?'))return;
      if(!(await authorizeNationalEmission()))return;
      const result=await emit(row);renderAll();
      alert(result.ok?'NFS-e confirmada na Sefin Nacional.\nChave: '+row.nationalKey:
        'Emissão não confirmada. NÃO reenviar sem consultar a DPS.\n'+(result.message||row.lastError));
    }catch(e){alert(e.message);}
  };
  window.emitAllNfse=async function(){
    try{await readiness();}catch(e){return alert(e.message);}
    if(!(nfse||[]).some(x=>isDecember(x)&&x.status==='emitida_nfse'&&x.nationalKey))return alert('Emita primeiro UMA nota de dezembro e confira o retorno oficial antes de usar Emitir todas.');
    const visible=[...new Set([...document.querySelectorAll('#view-nfse tbody tr[data-id]')].filter(tr=>tr.style.display!=='none').map(rowForTr).filter(Boolean))],eligible=[],skipped=[];
    visible.forEach(row=>{try{guard(row);eligible.push(row);}catch{skipped.push(row);}});
    if(!eligible.length)return alert('Nenhum rascunho nacional apto no filtro atual.');
    const total=eligible.reduce((s,x)=>s+Number(x.value||0),0);
    if(!confirm('EMITIR TODAS • PORTAL NACIONAL\n\nNotas: '+eligible.length+
      '\nValor: '+money(total)+'\nIgnoradas/históricas: '+skipped.length+
      '\n\nEnvio sequencial, sem repetição automática. Confirmar?'))return;
    try{if(!(await authorizeNationalEmission()))return;}catch(e){return alert(e.message);}
    openModal('Emissão Nacional',
      '<div class="notice">Enviando individualmente. Falha de comunicação interrompe o lote.</div>'+
      '<div id="nac-progress">Preparando...</div>'+
      '<div class="bulk-progress-track"><div id="nac-bar" class="bulk-progress-bar"></div></div>'+
      '<div id="nac-log" class="bulk-log"></div>');
    let done=0,ok=0,errors=0;
    for(const row of eligible){
      const result=await emit(row);
      done++;if(result.ok)ok++;else errors++;
      const p=document.getElementById('nac-progress');
      const b=document.getElementById('nac-bar');
      const log=document.getElementById('nac-log');
      if(p)p.textContent=done+' de '+eligible.length+' • Confirmadas '+ok+' • Pendentes/falhas '+errors;
      if(b)b.style.width=Math.round(done/eligible.length*100)+'%';
      if(log)log.textContent=(result.ok?'✓ ':'⚠ ')+row.client+' — DPS '+row.rpsNumber+' '+(result.message||row.lastError||'');
      if(result.ambiguous||result.halt)break;
    }
    renderAll();
    alert('Processamento nacional encerrado.\nConfirmadas: '+ok+
      '\nNão confirmadas: '+errors+'\nNão enviadas: '+(eligible.length-done)+
      '\n\nConfira pendências antes de retomar.');
  };
  window.consultarNfseNacional=async function(id){
    const row=rowById(id);if(!row||legacy(row))return;
    try{
      if(!row.nationalKey&&!row.nationalIdDps)return alert('Sem identificador nacional.');
      const d=validKey(row.nationalKey)?await api('/nfse/'+encodeURIComponent(keyOf(row.nationalKey))):
        await api('/dps/'+encodeURIComponent(row.nationalIdDps));
      if(d.found===false){
        // Só destravar a falha E2400 anterior à transmissão, mantendo a identidade original.
        const oldPreflightError=/Falha ao consultar a DPS nacional/i.test(row.lastError||'')&&/E2400/.test(row.lastError||'');
        const sameId=d.idDps==='DPS'+String(row.nationalIdDps||'').replace(/^DPS/,'');
        if(d.httpStatus===404&&sameId&&row.status==='enviando_nfse'&&!row.nationalKey&&!row.nfseNumber&&oldPreflightError){
          if(confirm('DPS não encontrada na SEFIN Nacional. A falha anterior ocorreu na consulta, antes da transmissão.\n\nVoltar a rascunho para permitir uma nova tentativa com a mesma DPS?')){
            row.status='rascunho';row.lastError='';saveData('nfse',nfse);renderAll();
            alert('DPS restaurada para rascunho. Você pode selecionar Emitir NF novamente.');
          }
          return;
        }
        return alert('DPS não encontrada no Portal Nacional. Se houver envio sem confirmação, confira o documento antes de reenviar.');
      }
      const key=keyOf(d.chaveAcesso||row.nationalKey);
      if(!validKey(key))return alert('Chave de acesso não retornada. Não reenviar sem verificar no portal.');
      const full=d.xml?d:await api('/nfse/'+encodeURIComponent(key));
      if(!full.xml||!full.chaveAcesso)return alert('Retorno inconclusivo: confira pelo portal.');
      row.nationalKey=full.chaveAcesso;row.nationalXml=full.xml;
      row.nfseNumber=full.numero||row.nfseNumber;
      let event;
      try{event=await api('/nfse/'+encodeURIComponent(key)+'/cancelamento');}
      catch(e){
        // A consulta do documento ainda funciona; uma consulta de evento inconclusiva jamais reativa nota cancelada ou libera reenvio.
        if(row.nationalCancelPending||row.status==='cancelada_nfse')return alert('NFS-e localizada, mas consulta de cancelamento inconclusiva. Confira o Portal Nacional.\n'+e.message);
        row.status='emitida_nfse';row.lastError='';await persistNational();renderAll();
        return alert('NFS-e nacional localizada. Não foi possível confirmar a situação do evento de cancelamento.\n'+e.message);
      }
      if(event.cancelado)applyCancellation(row,event);
      else if(row.status!=='cancelada_nfse'){row.status='emitida_nfse';row.lastError='';row.nationalCancelPending=false;}
      await persistNational();renderAll();alert(event.cancelado?'Cancelamento nacional confirmado.':'NFS-e nacional localizada ✅\n'+row.nationalKey);
    }catch(e){alert('Não foi possível consultar NFS-e:\n'+e.message);}
  };
  window.openNationalDanfse=function(id){
    const row=rowById(id),key=keyOf(row?.nationalKey);
    if(!validKey(key))return alert('Chave nacional ainda indisponível. Consulte Nacional primeiro.');
    window.open('https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave='+encodeURIComponent(key),'_blank','noopener');
  };
  window.downloadNationalPdf=async function(id){
    const row=rowById(id),key=keyOf(row?.nationalKey);
    if(!validKey(key)||!row.nfseNumber)return alert('Chave/número nacional ainda indisponível. Consulte Nacional primeiro.');
    if(row.status==='cancelada_nfse')return alert('Nota cancelada. Consulte o Portal Nacional e o XML do cancelamento.');
    try{
      const url='/api/nfse/nacional/pdf/'+encodeURIComponent(key)+'?'+new URLSearchParams({numero:String(row.nfseNumber),rps:String(row.rpsNumber||'')});
      const resp=await fetch(url,{cache:'no-store'});
      if(!resp.ok){const d=await resp.json().catch(()=>({}));throw new Error(d.error||'HTTP '+resp.status);}
      const blob=await resp.blob();
      if(!blob.type.includes('pdf'))throw new Error('Resposta inválida.');
      const file=URL.createObjectURL(blob),a=document.createElement('a');
      const name=String(row.client||'NFS-e').replace(/[<>:"/\\|?*\r\n]/g,' ').trim();
      a.href=file;a.download=name+' - NF '+row.nfseNumber+' - R$ '+Number(row.value||0).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2})+' - Espelho.pdf';
      document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(file),2000);
    }catch(e){alert('Não foi possível baixar o espelho da NFS-e. Use DANFSe Portal Nacional para consultar o documento.\n'+e.message);}
  };
  window.downloadNationalXml=function(id){
    const row=rowById(id);if(!row?.nationalXml)return alert('XML oficial indisponível. Consulte a nota.');
    const url=URL.createObjectURL(new Blob([row.nationalXml],{type:'application/xml'}));
    const a=document.createElement('a');a.href=url;a.download='NFSE-'+(row.nfseNumber||row.nationalKey||row.id)+'.xml';
    document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);
  };
  function applyCancellation(row,event){
    if(!event?.cancelado||keyOf(event.chaveAcesso)!==keyOf(row.nationalKey)||!event.xml||!event.eventId)throw new Error('Evento oficial não corresponde à nota.');
    Object.assign(row,{status:'cancelada_nfse',cancelDate:event.dataCancelamento,cancelCode:event.codigo,cancelReason:event.motivo,nationalCancelEventId:event.eventId,nationalCancelXml:event.xml,nationalCancelPending:false,lastError:''});
  }
  const oldCancel=window.openCancelNfse;
  let pendingCancel=null,submittingCancel=false;
  window.openCancelNfse=function(id){
    const row=rowById(id);
    if(!row?.nationalKey)return oldCancel?.apply(this,arguments);
    if(window.brcondosIsReadOnly?.())return alert('Seu acesso é somente para consulta.');
    if(row.status!=='emitida_nfse'||!validKey(row.nationalKey)||!row.nfseNumber)return alert('Somente uma NFS-e nacional emitida e ativa pode ser cancelada.');
    if((nfse||[]).filter(x=>keyOf(x.nationalKey)===keyOf(row.nationalKey)).length!==1)return alert('Chave duplicada. Revise o cadastro antes de cancelar.');
    if(row.nationalCancelPending)return alert('Existe uma solicitação sem confirmação. Use Consultar Nacional antes de reenviar.');
    pendingCancel=row;
    openModal('Cancelar NFS-e no Portal Nacional',`
      <div class="notice" style="border-left-color:var(--danger);background:#fff5f5"><b>Atenção:</b> o cancelamento fiscal é irreversível pelo sistema. Nenhum boleto ou recibo será cancelado.</div>
      <div class="modal-grid" style="margin-top:14px">
        ${field('NFS-e',`<input value="${esc(row.nfseNumber)}" disabled>`)}
        ${field('Cliente',`<input value="${esc(row.client)}" disabled>`)}
        ${field('Valor',`<input value="${money(row.value)}" disabled>`)}
        ${field('Motivo',`<select id="national_cancel_code"><option value="">Selecione</option><option value="1">1 - Erro na emissão</option><option value="2">2 - Serviço não prestado</option><option value="9">9 - Outros (incluindo duplicidade)</option></select>`)}
      </div>
      ${field('Justificativa obrigatória (15 a 255 caracteres)','<textarea id="national_cancel_reason" rows="3" maxlength="255" placeholder="Explique o motivo do cancelamento"></textarea>')}
      ${field('Confirme sua senha de login','<input id="national_cancel_password" type="password" autocomplete="new-password" placeholder="Digite sua senha">')}
      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px"><button class="btn" onclick="closeModal()">Voltar</button><button id="national_cancel_submit" class="btn danger" onclick="confirmNationalCancellation()">Confirmar cancelamento fiscal</button></div>
    `);
  };
  window.confirmNationalCancellation=async function(){
    const row=pendingCancel;
    if(submittingCancel||!row||row.status!=='emitida_nfse')return;
    const code=String(document.getElementById('national_cancel_code')?.value||'');
    const reason=String(document.getElementById('national_cancel_reason')?.value||'').trim().replace(/\s+/g,' ');
    const fieldPassword=document.getElementById('national_cancel_password');
    const password=String(fieldPassword?.value||'');
    if(!['1','2','9'].includes(code)||[...reason].length<15||[...reason].length>255||!password)return alert('Informe motivo, justificativa de 15 a 255 caracteres e sua senha.');
    if(!confirm('Cancelar definitivamente a NFS-e '+row.nfseNumber+' de '+row.client+' no Portal Nacional?'))return;
    const btn=document.getElementById('national_cancel_submit');
    submittingCancel=true;if(btn)btn.disabled=true;
    let submitted=false;
    try{
      const auth=await fetch('/api/auth/verify-nfse-password',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password})});
      const authData=await auth.json().catch(()=>({}));
      if(!auth.ok)throw new Error(authData.error||'Senha inválida.');
      if(fieldPassword)fieldPassword.value='';
      row.nationalCancelPending=true;
      await persistNational();
      submitted=true;
      const event=await api('/cancelar','POST',{chaveAcesso:keyOf(row.nationalKey),numero:String(row.nfseNumber),codigo:code,motivo:reason,confirmado:true});
      applyCancellation(row,event);
      closeModal();pendingCancel=null;
      if(event.sharedSaved){
        alert('NFS-e '+row.nfseNumber+' cancelada no Portal Nacional. O sistema será atualizado.');
        sessionStorage.removeItem('brcondos_just_hydrated_at');location.reload();return;
      }
      await persistNational();
      renderAll();alert('NFS-e '+row.nfseNumber+' cancelada no Portal Nacional.');
    }catch(e){
      if(submitted){closeModal();row.nationalCancelPending=true;renderAll();alert('Cancelamento não confirmado na base. NÃO reenvie antes de usar Consultar Nacional.\n'+e.message);}
      else {row.nationalCancelPending=false;alert('Solicitação não transmitida: '+e.message);}
    }finally{if(fieldPassword)fieldPassword.value='';if(btn)btn.disabled=false;submittingCancel=false;}
  };
  window.downloadNationalCancelXml=function(id){
    const row=rowById(id);if(!row?.nationalCancelXml)return alert('Consulte Nacional para obter o XML do evento.');
    const url=URL.createObjectURL(new Blob([row.nationalCancelXml],{type:'application/xml'}));
    const a=document.createElement('a');a.href=url;a.download='CANCELAMENTO-NFSE-'+row.nfseNumber+'.xml';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
  };
  const oldRender=window.renderNfse;
  if(typeof oldRender==='function')window.renderNfse=function(){
    const r=oldRender.apply(this,arguments);
    const view=document.getElementById('view-nfse');if(!view)return r;
    const subtitle=view.querySelector('.section-title span');
    if(subtitle)subtitle.textContent='Dezembro/2026 • Portal Nacional • Histórico preservado';
    const notice=view.querySelector('.notice');
    if(notice)notice.innerHTML='<b>Portal Nacional:</b> sincronize os boletos com vencimento em janeiro/2027 para gerar NFS-e de dezembro/2026. O ISS permanece no DAS. Emita uma nota e confira antes do lote. Novembro e histórico GISS ficam preservados.';
    const buttons=[...view.querySelectorAll('.section-title button')];
    const sync=buttons.find(b=>/Sincronizar faturamento/i.test(b.textContent||''));
    if(sync&&typeof window.syncNationalDecemberBilling==='function'){sync.textContent='↻ Sincronizar dezembro';sync.onclick=()=>window.syncNationalDecemberBilling();}
    const test=buttons.find(b=>/Testar Giss/i.test(b.textContent||''));
    if(test){test.textContent='✓ Testar Portal Nacional';test.onclick=()=>window.testNationalConnection();}
    const history=buttons.find(b=>/Atualizar Giss de todas/i.test(b.textContent||''));
    if(history)history.textContent='↻ Consultar histórico GISS';
    const bulk=buttons.find(b=>/Emitir todas/i.test(b.textContent||''));
    if(bulk){bulk.textContent='⚡ Emitir todas • Nacional';bulk.onclick=()=>window.emitAllNfse();if(!view.querySelector('.national-reconcile')){const btn=document.createElement('button');btn.className='btn national-reconcile';btn.textContent='↻ Consultar pendências nacionais';btn.onclick=()=>window.reconcileNationalPending();bulk.insertAdjacentElement('beforebegin',btn);}}
    [...view.querySelectorAll('tbody tr[data-id]')].forEach(tr=>{
      const row=rowForTr(tr),actions=tr.querySelector('td:last-child .actions');
      if(!row||!actions)return;
      if(isDecember(row)){
        const tax=tr.children[4];if(tax)tax.textContent='ISS no DAS';
        // O id interno legado pode coincidir; vincular emissão e consulta à DPS visível.
        for(const button of actions.querySelectorAll('button')){
          if(/Emitir NF/i.test(button.textContent||'')){button.removeAttribute('onclick');button.onclick=()=>window.emitNfseOne(row);}
          if(/Prévia XML/i.test(button.textContent||'')){button.removeAttribute('onclick');button.onclick=()=>window.previewNfseXml(row);}
        }
      }
      if(row.nationalKey||row.nationalIdDps){
        [...actions.querySelectorAll('button')].forEach(b=>{if(/Giss|Cancelar NF|PDF/i.test(b.textContent||'')||(row.status==='enviando_nfse'&&/Emitir NF|Prévia XML/i.test(b.textContent||'')))b.remove();});
        if(!actions.querySelector('.national-consult')){
          const b=document.createElement('button');b.className='btn small national-consult';b.textContent='Consultar Nacional';
          b.onclick=()=>window.consultarNfseNacional(row);actions.appendChild(b);
        }
        if(row.nationalKey&&!actions.querySelector('.national-pdf')){
          const b=document.createElement('button');b.className='btn small primary national-pdf';b.textContent='PDF (espelho)';b.title='PDF gerado com o XML autorizado da NFS-e';
          b.onclick=()=>window.downloadNationalPdf(row);if(row.status!=='cancelada_nfse')actions.appendChild(b);
          const portal=document.createElement('button');portal.className='btn small national-portal';portal.textContent='DANFSe Portal Nacional';portal.title='Consultar e baixar DANFSe no Portal Nacional';
          portal.onclick=()=>window.openNationalDanfse(row);actions.appendChild(portal);
        }
        if(row.nationalKey&&row.status==='emitida_nfse'&&!row.nationalCancelPending&&!actions.querySelector('.national-cancel')&&!window.brcondosIsReadOnly?.()){
          const b=document.createElement('button');b.className='btn small danger national-cancel';b.textContent='Cancelar NF';b.onclick=()=>window.openCancelNfse(row);actions.appendChild(b);
        }
        if(row.nationalCancelXml&&!actions.querySelector('.national-cancel-xml')){
          const b=document.createElement('button');b.className='btn small national-cancel-xml';b.textContent='XML cancelamento';b.onclick=()=>window.downloadNationalCancelXml(row);actions.appendChild(b);
        }
        if(row.nationalXml&&!actions.querySelector('.national-xml')){
          const b=document.createElement('button');b.className='btn small primary national-xml';b.textContent='XML oficial';
          b.onclick=()=>window.downloadNationalXml(row);actions.appendChild(b);
        }
      }else if(legacy(row)||!isDecember(row)){
        [...actions.querySelectorAll('button')].forEach(b=>{if(/Emitir NF|Prévia XML/i.test(b.textContent||''))b.remove();});
      }
    });
    return r;
  };
})();