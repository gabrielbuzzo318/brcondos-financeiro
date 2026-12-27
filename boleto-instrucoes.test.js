import test from 'node:test';
import assert from 'node:assert/strict';
import { faturamentoAdmInstrucao } from './boleto-instrucoes.js';

test('ADM: competência impressa é sempre o mês anterior ao vencimento',()=>{
  for(let month=1;month<=12;month++){
    const due='2027-'+String(month).padStart(2,'0')+'-10';
    const expected=month===1?'12/2026':String(month-1).padStart(2,'0')+'/2027';
    assert.equal(faturamentoAdmInstrucao({descricao:'Faturamento ADM - 10/2026',dataVencimento:due,detalhes:'Honorário ADM e RPA'}),'FATURAMENTO ADM - '+expected);
  }
  assert.equal(faturamentoAdmInstrucao({section:'ADM',due:'2027-03-31'}),'FATURAMENTO ADM - 02/2027');
  assert.equal(faturamentoAdmInstrucao({documento:'FAT-102026-ADM-001',dataVencimento:'2027-01-01'}),'FATURAMENTO ADM - 12/2026');
  assert.equal(faturamentoAdmInstrucao({description:'Faturamento ADM - Agosto/2026',due:'2026-09-10'}),'FATURAMENTO ADM - 08/2026');
  assert.equal(faturamentoAdmInstrucao({section:'ADM',due:''}),'FATURAMENTO ADM');
  assert.equal(faturamentoAdmInstrucao({section:'ADM',due:'2027-13-01'}),'FATURAMENTO ADM');
});

test('CONT e outras cobranças mantêm as instruções existentes',()=>{
  assert.equal(faturamentoAdmInstrucao({descricao:'Faturamento CONT - 10/2026',dataVencimento:'2027-01-10'}),null);
  assert.equal(faturamentoAdmInstrucao({description:'Cobrança avulsa',due:'2027-01-10'}),null);
});

test('Sicredi recebe somente a instrução ADM e preserva as instruções de CONT',async()=>{
  Object.assign(process.env,{SICREDI_ENV:'sandbox',SICREDI_API_KEY:'TESTE',SICREDI_CODIGO_BENEFICIARIO:'12345',SICREDI_COOPERATIVA:'1234',SICREDI_POSTO:'01',SICREDI_CODIGO_ACESSO:'TESTE',SICREDI_AUTH_URL:'https://example.invalid/auth',SICREDI_BASE_URL:'https://example.invalid'});
  const originalFetch=globalThis.fetch;
  const requests=[];
  globalThis.fetch=async(url,opts)=>{
    if(url==='https://example.invalid/auth')return new Response(JSON.stringify({access_token:'mock',expires_in:300}));
    assert.equal(url,'https://example.invalid/boletos');
    requests.push(JSON.parse(opts.body));
    return new Response('{}');
  };
  try{
    const {registrarBoletoSicredi}=await import('./sicredi.js');
    const common={dataVencimento:'2027-01-10',valor:3940,seuNumero:'123',pagador:{documento:'12345678901',cep:'12345678',nome:'Teste',endereco:'Rua Teste',cidade:'Teste',uf:'SP'}};
    await registrarBoletoSicredi({...common,descricao:'Faturamento ADM - 10/2026',detalhes:'HONORÁRIO ADM\nRPA',informativos:['OBS ANTIGA']});
    await registrarBoletoSicredi({...common,descricao:'Faturamento CONT - 10/2026',detalhes:'Honorário Cont'});
    assert.deepEqual(requests[0].informativos,['FATURAMENTO ADM - 12/2026']);
    assert.equal(requests[0].mensagens,undefined);
    assert.equal(requests[0].valor,3940);
    assert.equal(requests[0].dataVencimento,'2027-01-10');
    assert.deepEqual(requests[1].informativos,['Honorário Cont']);
    await assert.rejects(()=>registrarBoletoSicredi({...common,descricao:'Faturamento ADM - 10/2026',dataVencimento:'2027-13-10'}),/Data de vencimento inválida/);
    assert.equal(requests.length,2);
  }finally{globalThis.fetch=originalFetch;}
});
