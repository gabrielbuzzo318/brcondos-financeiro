// As instruções impressas/registradas de ADM não alteram a competência contábil.
export function faturamentoAdmInstrucao(input={}){
  const section=String(input.section||'').trim().toUpperCase();
  const description=String(input.descricao||input.description||'').trim();
  const reference=String(input.documento||input.docNumber||input.idTituloEmpresa||'').trim();
  if(section==='CONTABIL'||/^FATURAMENTO\s+CONT\b/i.test(description))return null;
  if(section!=='ADM'&&!/^FATURAMENTO\s+ADM\b/i.test(description)&&!/^FAT-\d{6}-ADM-/i.test(reference))return null;

  // Usa a data civil do vencimento, sem conversão de fuso e sem depender
  // do dia do mês nem do título da planilha. Janeiro volta a dezembro.
  const match=String(input.dataVencimento||input.due||'').trim().match(/^(\d{4})-(0[1-9]|1[0-2])-\d{2}$/);
  if(!match)return 'FATURAMENTO ADM';
  const year=Number(match[1]),month=Number(match[2]);
  const previousMonth=month===1?12:month-1;
  const previousYear=month===1?year-1:year;
  return 'FATURAMENTO ADM - '+String(previousMonth).padStart(2,'0')+'/'+String(previousYear).padStart(4,'0');
}
