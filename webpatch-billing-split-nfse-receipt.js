(function(){
  function num(v){const n=Number(v||0);return Number.isFinite(n)?n:0;}
  function isLockedNf(x){return !!(x?.nationalKey||x?.nationalIdDps||x?.nfseNumber||x?.gissOrigin||x?.gissProtocol||x?.gissInternalId||String(x?.status||'rascunho')!=='rascunho');}
  function isDecemberAdm(b){return /^2027-01-\d{2}$/.test(String(b?.due||''))&&!!b?.billingBreakdown&&String(b?.section||'').toUpperCase()!=='CONTABIL'&&(/^FATURAMENTO\s+ADM\b/i.test(String(b?.description||''))||String(b?.section||'').toUpperCase()==='ADM');}
  function isLockedReceipt(x){return ['gerado','gerado_recibo'].includes(String(x?.status||''));}
  function receiptCompetenceForBoleto(b){
    const m=String(b?.due||'').match(/^(\d{4})-(\d{2})-\d{2}$/);
    if(b?.billingBreakdown&&m&&Number(m[2])>=1&&Number(m[2])<=12&&m[0]>='2027-01-01'&&['ADM','CONTABIL'].includes(String(b.section||'').toUpperCase())){
      const date=new Date(Date.UTC(Number(m[1]),Number(m[2])-2,1));
      return date.toISOString().slice(0,7);
    }
    return String(b?.competence||'');
  }

  function detailSegment(details,kind){
    const raw=String(details||'').trim();
    // Cada assunto da coluna DETALHES fica separado por "+" ou por linha.
    const pieces=raw.split(/\s*\+\s*|[\r\n]+/).map(x=>x.trim()).filter(Boolean);
    const pattern=kind==='DP'?/^DP\b\s*[-:–]?\s*/i:kind==='DBE'?/^DBE\b\s*[-:–]?\s*/i:/^RPA\b\s*[-:–]?\s*/i;
    const piece=pieces.find(x=>pattern.test(x));
    if(piece)return piece.replace(pattern,'').trim();
    // Aceita DP no meio de uma frase sem capturar o texto referente a RPA.
    const match=raw.match(kind==='DP'?/\bDP\b\s*[-:–]?\s*([^+\r\n]+)/i:kind==='DBE'?/\bDBE\b\s*[-:–]?\s*([^+\r\n]+)/i:/\bRPA\b\s*[-:–]?\s*([^+\r\n]+)/i);
    return match?match[1].trim():'';
  }

  function receiptLinesFromBreakdown(b){
    const d=b?.billingBreakdown||{};
    const lines=[];
    const add=(label,value)=>{value=num(value);if(value>0)lines.push(label+' - '+money(value));};
    add('Módulo cobrança',d.moduloCobranca);
    add('Módulo manutenção',d.moduloManutencao);
    add('Assemb. Extra',d.assembleiaExtra);
    add('Livros - Emissão de Livro',d.livros);
    if(num(d.dp)>0){
      const description=detailSegment(d.detalhes,'DP');
      add('DP'+(description?' - '+description:' - Descrição não encontrada em DETALHES'),d.dp);
    }
    const dbe=num(d.dbe);
    if(dbe>0){
      const description=detailSegment(d.detalhes,'DBE');
      lines.push('DBE - '+money(dbe)+(description?' - '+description:''));
    }
    const rpa=num(d.rpa);
    if(rpa>0){
      const description=detailSegment(d.detalhes,'RPA');
      lines.push('RPA - '+money(rpa)+(description?' - RPA '+description:''));
    }
    return lines;
  }

  function extrasTotal(b){
    const d=b?.billingBreakdown||{};
    return num(d.dbe)+num(d.moduloCobranca)+num(d.moduloManutencao)+num(d.assembleiaExtra)+num(d.rpa)+num(d.livros)+num(d.dp);
  }

  async function syncReceiptsOnly(){
    const comp=document.getElementById('receipt_comp_filter')?.value||'2026-12';
    if(!/^\d{4}-\d{2}$/.test(comp))return alert('Selecione a competência dos recibos.');
    let created=0,updated=0,locked=0,skipped=0;
    const before=JSON.stringify(receipts);
    const source=boletos.filter(b=>b.billingBreakdown&&['ADM','CONTABIL'].includes(String(b.section||'').toUpperCase())&&receiptCompetenceForBoleto(b)===comp);
    for(const b of source){
      const d=b.billingBreakdown;
      const isCont=String(b.section||'').toUpperCase()==='CONTABIL';
      let value=isCont?num(d.honorarioCont):extrasTotal(b);
      let lines=isCont?['Honorário Cont - '+money(value)]:receiptLinesFromBreakdown(b);
      // Os recibos de 10/2026 com valores integrais foram conferidos manualmente.
      if(comp==='2026-10'&&['1792857357827029','1792857357827033','1792857357827039','1792857357827038'].includes(String(b.id))){skipped++;continue;}
      const matches=receipts.filter(x=>String(x.sourceBoletoId)===String(b.id));
      if(matches.length>1){skipped++;continue;}
      const existing=matches[0];
      if(existing&&isLockedReceipt(existing)){locked++;continue;}
      if(value<=0){if(existing)skipped++;continue;}
      const c=clients.find(x=>String(x.id)===String(b.clientId))||findClientByLooseName(b.client);
      const issueDate=receiptDefaultIssueDate(comp,b.due||'');
      if(existing){
        const fields={competence:comp,dueDate:b.due||issueDate,issueDate};
        // Preserve valores, descrições, número e demais ajustes manuais dos recibos existentes.
        if(Object.entries(fields).some(([k,v])=>existing[k]!==v)){Object.assign(existing,fields);updated++;}
      }else{
        receipts.push(normalizeReceipt({id:Date.now()+Math.floor(Math.random()*100000),sourceBoletoId:b.id,clientId:c?.id||Number(b.clientId||0),client:c?.name||b.client,competence:comp,issueDate,dueDate:b.due||issueDate,value,description:lines.join('\n'),details:isCont?'':String(d.detalhes||''),receiptNumber:nextReceiptNumber(comp.slice(0,4)),status:'pendente',billingSplitType:isCont?'honorario_cont':'extras'}));
        created++;
      }
    }
    try{
      if(before!==JSON.stringify(receipts)){
        saveData('receipts',receipts);
        if(typeof window.brcondosFlushSharedState!=='function')throw new Error('Sincronização indisponível.');
        const result=await window.brcondosFlushSharedState();
        if(!result?.ok||!result.updated_at)throw new Error('Gravação compartilhada não confirmada.');
      }
      renderAll();
      const filter=document.getElementById('receipt_comp_filter');
      if(filter){filter.value=comp;window.filterReceiptsTable?.();}
      alert('Recibos — '+comp.slice(5)+'/'+comp.slice(0,4)+'\n\nCriados: '+created+'\nAtualizados: '+updated+'\nGerados preservados: '+locked+'\nPara revisão: '+skipped+'\nNFS-e não alteradas.');
    }catch(e){alert('Não foi possível confirmar a sincronização. Atualize a página antes de tentar novamente. '+(e.message||''));}
  }
  window.syncReceiptsOnly=syncReceiptsOnly;

  function syncSplitBilling(onlyDecember=false){
    onlyDecember=onlyDecember===true;
    const source=boletos.filter(b=>{
      if(onlyDecember&&!isDecemberAdm(b))return false;
      if(!b.competence)return false;
      const d=b.billingBreakdown||{};
      const isNewCont=String(b.section||'').toUpperCase()==='CONTABIL' && num(d.honorarioCont)>0;
      return isNewCont || (b.section!=='CONTABIL' && !/CONTABIL/i.test(String(b.description||'')));
    });
    let nfCreated=0,nfUpdated=0,recCreated=0,recUpdated=0,ignored=0,missingClient=0,locked=0,legacy=0;
    const missingClientNames=[];

    source.forEach((b,i)=>{
      const c=clients.find(x=>x.id===b.clientId)||findClientByLooseName(b.client);
      const split=!!(b.billingBreakdown && typeof b.billingBreakdown==='object');
      if(!c){missingClient++;missingClientNames.push(b.client||'Cliente sem nome');}
      if(!split){
        if(!c)return;
        // Mantém a lógica antiga para boletos históricos/PDF que não vieram da nova planilha.
        const nfExisting=nfse.find(x=>String(x.sourceBoletoId)===String(b.id));
        const recExisting=receipts.find(x=>String(x.sourceBoletoId)===String(b.id));

        if(c.billingDocument==='receipt'){
          if(recExisting){ignored++;return;}
          if(nfExisting){
            if(isLockedNf(nfExisting)){locked++;return;}
            nfse=nfse.filter(x=>x.id!==nfExisting.id);
          }
          const issueDate=receiptDefaultIssueDate(b.competence,b.due||'');
          const year=String(b.competence||issueDate).slice(0,4);
          receipts.push(normalizeReceipt({
            id:Date.now()+i+Math.floor(Math.random()*100),
            sourceBoletoId:b.id,clientId:c?.id||Number(b.clientId||0),client:c?.name||b.client,
            competence:b.competence,issueDate,value:Number(b.value||0),
            description:'Honorários administrativos',receiptNumber:nextReceiptNumber(year),status:'pendente'
          }));
          recCreated++;legacy++;return;
        }

        if(nfExisting){ignored++;return;}
        if(recExisting){
          if(isLockedReceipt(recExisting)){locked++;return;}
          receipts=receipts.filter(x=>x.id!==recExisting.id);
        }
        nfse.push({
          id:Date.now()+i+Math.floor(Math.random()*100),sourceBoletoId:b.id,clientId:c.id||b.clientId||0,client:b.client,
          competence:b.competence,value:Number(b.value||0),description:'Honorários Administrativos',
          rpsNumber:nextRpsNumber(),issueDate:today(),serviceDate:'',aliquotaPct:null,status:'rascunho',
          nfseNumber:'',verificationCode:'',gissProtocol:'',lastError:'',gissResponse:null
        });
        nfCreated++;legacy++;return;
      }

      const isCont=String(b.section||'').toUpperCase()==='CONTABIL' && num(b.billingBreakdown.honorarioCont)>0;
      const receiptComp=receiptCompetenceForBoleto(b);
      const honorario=num(b.billingBreakdown.honorarioAdm)+num(b.billingBreakdown.fopag)+num(b.billingBreakdown.spedEfd)+num(b.billingBreakdown.eSocial);
      const honorarioCont=num(b.billingBreakdown.honorarioCont);
      let receiptValue=isCont?honorarioCont:extrasTotal(b);
      let receiptLines=isCont
        ? ['Honorário Cont - '+money(honorarioCont)]
        : receiptLinesFromBreakdown(b);
      // Exceções confirmadas: recibo integral de ADM na competência 10/2026.
      if(String(b.competence)==='2026-10'){
        const overrides={
          '1792857357827029':[3615,['Honorários ADM - R$ 1.994,00','DBE - Emissão de CNPJ - R$ 1.621,00']],
          '1792857357827033':[3909,['Honorários ADM - R$ 2.288,00','DBE - Emissão de CNPJ - R$ 1.621,00']],
          '1792857357827039':[1680,['Honorários ADM - R$ 1.640,00','Módulo Manutenção - R$ 40,00']],
          '1792857357827038':[4924,['Honorários ADM - R$ 4.924,00']]
        };
        const manual=overrides[String(b.id)];
        if(manual){receiptValue=manual[0];receiptLines=manual[1];}
      }
      let nfExisting=nfse.find(x=>String(x.sourceBoletoId)===String(b.id));
      let recExisting=receipts.find(x=>String(x.sourceBoletoId)===String(b.id));

      // Quadro HONORÁRIOS CONTÁBEIS - ASSOCIAÇÕES: nunca gera NFS-e.
      if(isCont){
        if(nfExisting){
          if(isLockedNf(nfExisting)){locked++;}
          else{nfse=nfse.filter(x=>x.id!==nfExisting.id);nfUpdated++;}
        }
        if(receiptValue>0){
          const issueDate=receiptDefaultIssueDate(receiptComp,b.due||'');
          const receiptDescription=receiptLines.join('\n');
          if(recExisting){
            if(isLockedReceipt(recExisting)){
              if(Math.abs(num(recExisting.value)-receiptValue)>0.005)locked++;
            }else{
              recExisting.clientId=c?.id||Number(b.clientId||0);
              recExisting.client=c?.name||b.client;
              recExisting.competence=receiptComp;
              recExisting.dueDate=b.due||issueDate;
              recExisting.issueDate=issueDate;
              recExisting.value=receiptValue;
              recExisting.description=receiptDescription;
              recExisting.details='';
              recExisting.billingSplitType='honorario_cont';
              recUpdated++;
            }
          }else{
            const year=String(receiptComp||issueDate).slice(0,4);
            receipts.push(normalizeReceipt({
              id:Date.now()+i+7000+Math.floor(Math.random()*100),
              sourceBoletoId:b.id,clientId:c?.id||Number(b.clientId||0),client:c?.name||b.client,
              competence:receiptComp,issueDate,dueDate:b.due||issueDate,value:receiptValue,
              description:receiptDescription,details:'',
              receiptNumber:nextReceiptNumber(year),status:'pendente',billingSplitType:'honorario_cont'
            }));
            recCreated++;
          }
        }
        return;
      }

      // NFS-e = HNO ADM COND + FOPAG + SPED-EFD + E-SOCIAL.
      const nfCompetence=isDecemberAdm(b)?'2026-12':b.competence;
      if(honorario>0 && c){
        // Um faturamento ADM mensal por condomínio: nunca cria segunda nota sem revisão.
        const duplicate=nfCompetence==='2026-12'&&nfse.some(x=>x!==nfExisting&&String(x.competence)==='2026-12'&&(String(x.clientId||'')===String(c.id||'')&&!!c.id||looseName(x.client)===looseName(c.name||b.client)));
        if(duplicate){locked++;if(onlyDecember)return;}
        else {
        if(nfExisting){
          if(isLockedNf(nfExisting)){
            if(Math.abs(num(nfExisting.value)-honorario)>0.005)locked++;
          }else{
            nfExisting.clientId=c.id||b.clientId||0;
            nfExisting.client=c.name||b.client;
            if(nfExisting.competence!==nfCompetence)nfExisting.serviceDate='';
            nfExisting.competence=nfCompetence;
            nfExisting.value=honorario;
            nfExisting.description='Honorários Administrativos';
            nfExisting.billingSplitType='honorario_adm';
            nfUpdated++;
          }
        }else{
          nfse.push({
            id:Date.now()+i+Math.floor(Math.random()*100),sourceBoletoId:b.id,
            clientId:c.id||b.clientId||0,client:c.name||b.client,
            competence:nfCompetence,value:honorario,description:'Honorários Administrativos',
            rpsNumber:nextRpsNumber(),issueDate:today(),serviceDate:'',aliquotaPct:null,status:'rascunho',
            nfseNumber:'',verificationCode:'',gissProtocol:'',lastError:'',gissResponse:null,
            billingSplitType:'honorario_adm'
          });
          nfCreated++;
        }
        }
      }else if(honorario<=0 && nfExisting && !isLockedNf(nfExisting)){
        nfse=nfse.filter(x=>x.id!==nfExisting.id);
        nfUpdated++;
      }

      if(onlyDecember)return;
      // Recibo = TODOS OS DEMAIS CAMPOS.
      if(receiptValue>0){
        const issueDate=receiptDefaultIssueDate(receiptComp,b.due||'');
        const receiptDescription=receiptLines.join('\n');
        if(recExisting){
          if(isLockedReceipt(recExisting)){
            if(Math.abs(num(recExisting.value)-receiptValue)>0.005)locked++;
          }else{
            recExisting.clientId=c?.id||Number(b.clientId||0);
            recExisting.client=c?.name||b.client;
            recExisting.competence=receiptComp;
            recExisting.dueDate=b.due||issueDate;
            recExisting.issueDate=issueDate;
            recExisting.value=receiptValue;
            recExisting.description=receiptDescription;
            recExisting.details=String(b.billingBreakdown.detalhes||'');
            recExisting.billingSplitType='extras';
            recUpdated++;
          }
        }else{
          const year=String(receiptComp||issueDate).slice(0,4);
          receipts.push(normalizeReceipt({
            id:Date.now()+i+5000+Math.floor(Math.random()*100),
            sourceBoletoId:b.id,clientId:c?.id||Number(b.clientId||0),client:c?.name||b.client,
            competence:receiptComp,issueDate,dueDate:b.due||issueDate,value:receiptValue,
            description:receiptDescription,details:String(b.billingBreakdown.detalhes||''),
            receiptNumber:nextReceiptNumber(year),status:'pendente',billingSplitType:'extras'
          }));
          recCreated++;
        }
      }else if(recExisting && !isLockedReceipt(recExisting)){
        receipts=receipts.filter(x=>x.id!==recExisting.id);
        recUpdated++;
      }
    });

    saveData('nfse',nfse);
    if(!onlyDecember)saveData('receipts',receipts);
    renderAll();

    alert(
      (onlyDecember?'DEZEMBRO/2026 — NFS-e':'SINCRONIZAÇÃO CONCLUÍDA ✅')+'\n\n'+
      'NFS-e (Honorários Administrativos): '+(nfCreated+nfUpdated)+'\n'+
      (onlyDecember?'Recibos: não alterados\n':'Recibos (demais valores + Honorário Cont): '+(recCreated+recUpdated)+'\n')+
      'Já sincronizados: '+ignored+'\n'+
      'Cliente não encontrado: '+missingClient+(missingClientNames.length?' ('+[...new Set(missingClientNames)].join(', ')+')':'')+'\n'+
      'Documentos já emitidos/gerados e preservados: '+locked+
      (legacy?'\n\n'+legacy+' boleto(s) antigo(s) mantiveram a regra anterior.':'')
    );
  }

  window.syncNationalDecemberBilling=()=>syncSplitBilling(true);
  window.syncBillingFromBoletos=syncSplitBilling;
  window.syncNfseFromBoletos=syncSplitBilling;

  const originalReceiptPage=window.receiptPageHtml;
  window.receiptPageHtml=function(row){
    if(!['extras','honorario_cont'].includes(String(row?.billingSplitType||''))){
      return originalReceiptPage(row);
    }
    const c=receiptClient(row);
    const clientName=String(c?.name||row.client||'-').toUpperCase();
    const address=receiptAddress(c);
    const details=String(row.description||'').split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
    const list=details.map(x=>'<div style="margin:5px 0"><b>• '+esc(x)+'</b></div>').join('');
    return `<section class="receipt-page">
      <div class="receipt-number">RECIBO Nº ${esc(row.receiptNumber||'-')}</div>
      <div class="receipt-logo-slot"></div>
      <h1>RECIBO DE PRESTAÇÃO DE SERVIÇO</h1>
      <div class="receipt-text">
        RECEBEMOS DE <b><u>${esc(clientName)}</u></b>, SITO A ${esc(address)}, A IMPORTÂNCIA DE
        <b>${money(row.value)}</b> (${esc(receiptAmountWords(row.value))}), REFERENTE AOS SERVIÇOS DA COMPETÊNCIA
        ${esc(receiptCompetenceLabel(row.competence))}:
        <div style="margin-top:10mm;text-transform:none;line-height:1.45">${list}</div>
      </div>
      <div class="receipt-date">São José do Rio Preto/SP, ${esc(receiptDateLong(row.issueDate))}</div>
      <div class="receipt-sign">
        <div style="font-family:'Brush Script MT','Segoe Script','Lucida Handwriting',cursive;font-size:26px;font-style:italic;margin-bottom:6px;">Marco Antonio Dosualdo</div>
        <div class="receipt-line"></div>
        <div style="font-weight:700">COMARC ADMINISTRAÇÃO DE CONDOMÍNIOS LTDA</div>
        <div style="font-weight:700">UNIDADE SÃO JOSÉ DO RIO PRETO</div>
        <div style="font-weight:700">CNPJ 29.941.735/0001-00</div>
      </div>
    </section>`;
  };

  function updateReceiptsHelp(){
    const view=document.getElementById('view-recibos');
    if(!view)return;
    const subtitle=view.querySelector('.section-title span');
    if(subtitle)subtitle.textContent='Recibos de DBE, módulos, assembleias extras, RPAs e honorários contábeis das associações';
    const notice=view.querySelector('.notice');
    if(notice)notice.innerHTML='<b>Regra da planilha nova:</b> no quadro ADM, a NFS-e recebe somente <b>Honorário Adm</b> e os demais itens viram Recibo. No quadro <b>Honorários Contábeis - Associações</b>, <b>não é criada NFS-e</b>: o Honorário Cont é emitido somente por Recibo.';
  }

  const oldRenderReceipts=window.renderReceipts;
  if(typeof oldRenderReceipts==='function'){
    window.renderReceipts=function(){
      const r=oldRenderReceipts.apply(this,arguments);
      try{updateReceiptsHelp();}catch(_){}
      return r;
    };
  }
})();